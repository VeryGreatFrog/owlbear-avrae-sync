import type { Image, Item } from "@owlbear-rodeo/sdk";
import type { CombatantData } from "../../types";
import type { MarkerKind } from "./Markers";
import OBR from "@owlbear-rodeo/sdk";
import { getHealthDisplay } from "../combat/MonsterHealth";
import room from "../room/RoomSettings";
import { buildArmorClassToken } from "./ArmorClassMarker";
import { buildConditionTokens } from "./ConditionMarkers";
import { buildCurrentTurnToken } from "./CurrentTurnMarker";
import { buildDeadMarker, buildDownedMarker, buildHealthStatusToken, buildHealthToken, isDowned } from "./HealthMarkers";
import { rememberPlaces } from "./MarkerPlaces";
import { getDeadCombatant, getMarker } from "./Markers";

/** What has to change in the scene */
export interface Changes {
	toAdd: Item[];
	/** The IDs of items, which can be in it more than once */
	toDelete: string[];
}

/** Whether anything which is drawn on the token is different */
export const hasChanged = (combatant: CombatantData, cached?: CombatantData) =>
	(["hp", "maxHp", "thp", "hpStatus", "ac", "conditions", "isConditionsOutdated", "isCurrentTurn", "isHidden", "isPlayer"] as const).some(key => combatant[key] !== cached?.[key]);

/**
 * Draw what changed about a combatant on its token
 * @param item The token
 * @param combatant The combatant as it is now
 * @param cached The combatant as it was drawn before. Without it, everything is drawn again.
 * @param markers What is on the token now
 * @param sceneDpi The size of a grid cell
 */
export const updateMarkers = async (item: Image, combatant: CombatantData, cached: CombatantData | undefined, markers: Item[], sceneDpi: number): Promise<Changes> => {
	const { name, hp, maxHp, thp, hpStatus, ac, conditions, isConditionsOutdated, isCurrentTurn, isHidden } = combatant;
	const boundingBox = await OBR.scene.items.getItemBounds([item.id]);
	const toAdd: Item[] = [];
	// Nothing from before should stay when everything is drawn again, like conditions which ended in the meantime
	const toDelete = cached === undefined ? markers.map(({ id }) => id) : [];

	const remove = (kind: MarkerKind) => {
		toDelete.push(...markers.filter(marker => Boolean(getMarker(marker)?.[kind])).map(({ id }) => id));
	};
	const replace = (kind: MarkerKind, items: Item[]) => {
		toAdd.push(...items);
		remove(kind);
	};

	// The health is marked as outdated while Avrae does not show it
	const style = { display: getHealthDisplay(combatant), isOutdated: isHidden };
	const isStyleChanged = isHidden !== cached?.isHidden || combatant.isPlayer !== cached?.isPlayer;
	if (isStyleChanged || hp !== cached?.hp || maxHp !== cached?.maxHp || thp !== cached?.thp) {
		if (hp !== undefined || maxHp !== undefined || thp !== undefined)
			replace("isHealth", buildHealthToken(item, boundingBox, [hp ?? 0, maxHp ?? 0, thp ?? 0], sceneDpi, style));
		else if ([cached?.hp, cached?.maxHp, cached?.thp].some(Boolean))
			remove("isHealth");
	}
	if (isStyleChanged || hpStatus !== cached?.hpStatus) {
		if (hpStatus !== undefined)
			replace("isHealthStatus", buildHealthStatusToken(item, boundingBox, name, hpStatus, sceneDpi, style));
		else if (cached?.hpStatus !== undefined && cached.hpStatus !== "")
			remove("isHealthStatus");
	}
	if (isDowned(combatant) !== (cached !== undefined && isDowned(cached)))
		replace("isDowned", isDowned(combatant) ? buildDownedMarker(item, boundingBox, sceneDpi) : []);
	// Without an AC, always check that no marker is left, as it should not stay on a creature
	if (ac === undefined)
		remove("isArmorClass");
	else if (ac !== cached?.ac)
		replace("isArmorClass", buildArmorClassToken(item, boundingBox, ac, sceneDpi));
	if (conditions !== cached?.conditions || isConditionsOutdated !== cached?.isConditionsOutdated) {
		const effectStyle = { display: room.effectDisplay, hidesDurations: room.hidesDurations, isOutdated: isConditionsOutdated };
		replace("isCondition", conditions === undefined ? [] : buildConditionTokens(item, boundingBox, conditions, sceneDpi, effectStyle));
	}
	if (isCurrentTurn !== cached?.isCurrentTurn)
		replace("isCurrentTurn", isCurrentTurn === undefined ? [] : [buildCurrentTurnToken(item, boundingBox, sceneDpi)]);
	return { toAdd: rememberPlaces(toAdd, item), toDelete };
};

/**
 * Remove what is drawn on a token which belongs to nobody in the combat. Only the skull of a dead combatant stays,
 * unless that combatant is still in the combat, because then this token was renamed or unlinked.
 * @param item The token
 * @param markers What is on the token now
 * @param combatantNames Everyone in the combat
 * @param missedDeath Whose death still has to be drawn on this token, if any
 * @param sceneDpi The size of a grid cell
 */
export const clearMarkers = async (item: Image, markers: Item[], combatantNames: string[], missedDeath: string | undefined, sceneDpi: number): Promise<Changes> => {
	const isGone = (name: string) => !combatantNames.includes(name);
	const leftovers = markers.filter((marker) => {
		const name = getDeadCombatant(marker);
		return name === undefined || !isGone(name);
	});
	const hasDeadMarker = leftovers.length < markers.length;
	return {
		toAdd: missedDeath !== undefined && isGone(missedDeath) && !hasDeadMarker
			? buildDeadMarker(item, await OBR.scene.items.getItemBounds([item.id]), missedDeath, sceneDpi)
			: [],
		toDelete: leftovers.map(({ id }) => id)
	};
};

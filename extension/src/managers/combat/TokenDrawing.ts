/* Changes what is drawn on the tokens in the open scene. Only whoever draws on the tokens may use this, see Drawer.ts. */
import type { Image, Item } from "@owlbear-rodeo/sdk";
import type { CombatantData } from "../../types";
import type { Changes } from "../markers/TokenMarkers";
import OBR from "@owlbear-rodeo/sdk";
import { isDead } from "../markers/HealthMarkers";
import { getDeadCombatant, getMarker, isMarker } from "../markers/Markers";
import { clearMarkers, hasChanged, updateMarkers } from "../markers/TokenMarkers";
import nameLinks from "../tokens/NameLinks";
import { isCharacterToken } from "../tokens/Tokens";
import drawer from "./Drawer";
import { missedDeaths } from "./MissedDeaths";

type Combatants = Record<string, CombatantData>;

// Tokens which missed an update because someone had them selected
const skippedTokenIds = new Set<string>();

/** The tokens which are selected by anyone in the room */
const getSelectedIds = async () => {
	const [selection, players] = await Promise.all([OBR.player.getSelection(), OBR.party.getPlayers()]);
	return new Set([...selection ?? [], ...players.flatMap(player => player.selection ?? [])]);
};

const noChanges: Changes = { toAdd: [], toDelete: [] };

/** What the tokens are drawn from */
interface Drawing {
	combatants: Combatants;
	/** The combatants as they are on the tokens now. Who is not in it is drawn from scratch. */
	drawn: Partial<Record<string, CombatantData>>;
	/** The tokens to leave alone, as someone is using them */
	selectedIds: Set<string>;
	sceneDpi: number;
}

/** Find out what to change on a token. When it is selected that is nothing, but it is remembered if it has to be drawn later. */
const getChanges = async (item: Image, markers: Item[], { combatants, drawn, selectedIds, sceneDpi }: Drawing): Promise<Changes> => {
	const names = Object.keys(combatants);
	// Without any combatants the last state is kept until it is cleared
	if (names.length === 0)
		return noChanges;

	const isSelected = selectedIds.has(item.id);
	const name = nameLinks.findCombatantName(item, names);
	const combatant = name === undefined ? undefined : combatants[name];
	if (name === undefined || !combatant) {
		const changes = await clearMarkers(item, markers, names, missedDeaths.get(item.id), sceneDpi);
		if (isSelected) {
			if (changes.toAdd.length > 0 || changes.toDelete.length > 0)
				skippedTokenIds.add(item.id);
			return noChanges;
		}
		missedDeaths.delete(item.id);
		return changes;
	}

	if (isSelected) {
		if (hasChanged(combatant, drawn[name]))
			skippedTokenIds.add(item.id);
		if (isDead(combatant.hpStatus))
			missedDeaths.set(item.id, name);
		else
			missedDeaths.delete(item.id);
		return noChanges;
	}
	missedDeaths.delete(item.id);
	return updateMarkers(item, combatant, drawn[name], markers, sceneDpi);
};

/** The markers which say that it is someone's turn, on tokens of which the turn is over. Also on selected ones, as only one combatant or group can have the turn. */
const findOldTurnMarkers = (items: Image[], markers: Item[], combatants: Combatants) => {
	const names = Object.keys(combatants);
	const hasTurn = (item: Image) => combatants[nameLinks.findCombatantName(item, names) ?? ""]?.isCurrentTurn === true;
	const currentIds = new Set(items.filter(hasTurn).map(({ id }) => id));
	return markers.filter(marker => Boolean(getMarker(marker)?.isCurrentTurn) && !currentIds.has(marker.attachedTo ?? ""));
};

/** Add the new markers before the old ones are removed, so that nothing blinks */
const applyChanges = async (toAdd: Item[], toDelete: Set<string>) => {
	if (toAdd.length > 0)
		await OBR.scene.items.addItems(toAdd);
	try {
		if (toDelete.size > 0)
			await OBR.scene.items.deleteItems([...toDelete]);
	}
	catch (error) {
		// Do not leave the new markers on top of the old ones
		await OBR.scene.items.deleteItems(toAdd.map(({ id }) => id)).catch(() => {});
		throw error;
	}
};

/**
 * Change what is different on the tokens in this scene. Returns false when someone else took over before that.
 * @param combatants The combatants as they are now
 * @param drawnBefore The combatants as they were last drawn
 * @param onlyIds The tokens to redraw from scratch. Without it, all tokens are updated.
 */
export const drawTokens = async (combatants: Combatants, drawnBefore: Combatants, onlyIds?: Set<string>) => {
	const sceneDpi = await OBR.scene.grid.getDpi();
	const markers = await OBR.scene.items.getItems(isMarker);
	const items = (await OBR.scene.items.getItems(isCharacterToken)).filter(item => !onlyIds || onlyIds.has(item.id));
	const drawing: Drawing = {
		combatants,
		// Redrawn tokens may show another combatant, so nothing on them can be reused
		drawn: onlyIds ? {} : drawnBefore,
		// A token is still selected while it is being renamed, so only skip selected tokens in regular updates
		selectedIds: onlyIds ? new Set() : await getSelectedIds(),
		sceneDpi
	};

	const toAdd: Item[] = [];
	const toDelete = new Set<string>();
	for (const item of items) {
		const changes = await getChanges(item, markers.filter(({ attachedTo }) => attachedTo === item.id), drawing);
		toAdd.push(...changes.toAdd);
		changes.toDelete.forEach(id => toDelete.add(id));
		if (onlyIds)
			skippedTokenIds.delete(item.id);
	}
	if (!onlyIds)
		findOldTurnMarkers(items, markers, combatants).forEach(({ id }) => toDelete.add(id));

	// Whoever took over does not know about these markers, so they would be on the tokens twice
	if (!drawer.isActive)
		return false;
	await applyChanges(toAdd, toDelete);
	return true;
};

/** Get the tokens which missed an update while they were selected, and no longer are. They count as updated after this. */
export const takeDeselected = async () => {
	if (skippedTokenIds.size === 0)
		return [];
	const selectedIds = await getSelectedIds();
	const deselected = [...skippedTokenIds].filter(id => !selectedIds.has(id));
	deselected.forEach(id => skippedTokenIds.delete(id));
	return deselected;
};

/** Forget which tokens missed an update */
export const forgetSkipped = () => skippedTokenIds.clear();

/** Remove what was drawn on the tokens in this scene. With `keepDead`, the skull on dead creatures stays. */
export const removeMarkers = async (keepDead = false) => {
	const markers = await OBR.scene.items.getItems(item => isMarker(item) && !(keepDead && getDeadCombatant(item) !== undefined));
	if (markers.length > 0)
		await OBR.scene.items.deleteItems(markers.map(({ id }) => id));
};

import type { MapScene } from "./MapScene";
import OBR from "@owlbear-rodeo/sdk";
import tokenManager from "../combat/TokenManager";
import { measureDistances } from "../movement/Distances";
import nameLinks from "../tokens/NameLinks";
import { isCharacterToken } from "../tokens/Tokens";
import { MapUnavailableError } from "./MapScene";

/** Everything in the scene which decides what players see. With a character, the picture and the distances are about that one. */
export const readScene = async (character?: string): Promise<MapScene> => {
	if (!await OBR.scene.isReady())
		throw new MapUnavailableError("Open a scene first.");
	const { scene } = OBR;
	const [items, localItems, metadata, isFilled, fogColor, dpi, type, color, opacity, lineType] = await Promise.all([
		scene.items.getItems(),
		scene.local.getItems(),
		scene.getMetadata(),
		scene.fog.getFilled(),
		scene.fog.getColor(),
		scene.grid.getDpi(),
		scene.grid.getType(),
		scene.grid.getColor(),
		scene.grid.getOpacity(),
		scene.grid.getLineType()
	]);
	const combatantNames = Object.keys(tokenManager.combatants);
	// The server can know a combatant a moment earlier
	if (character !== undefined && !combatantNames.includes(character))
		combatantNames.push(character);
	const combatants = items.filter(isCharacterToken).flatMap((item) => {
		const name = nameLinks.findCombatantName(item, combatantNames);
		return name === undefined ? [] : [{ id: item.id, name, isCurrentTurn: Boolean(tokenManager.combatants[name]?.isCurrentTurn) }];
	});
	const centerIds = character === undefined ? undefined : new Set(combatants.filter(({ name }) => name === character).map(({ id }) => id));
	const fogItems = items.filter(item => item.layer === "FOG");
	const bounds = await Promise.all(fogItems.map(async ({ id }) => [id, await scene.items.getItemBounds([id])] as const));
	return {
		items,
		localItems,
		metadata,
		combatantIds: new Set(combatants.map(({ id }) => id)),
		centerIds,
		currentTurnIds: centerIds ?? new Set(combatants.filter(({ isCurrentTurn }) => isCurrentTurn).map(({ id }) => id)),
		measure: measureDistances,
		fogBounds: new Map(bounds),
		fog: { isFilled, color: fogColor },
		grid: { dpi, type, color, opacity, lineType }
	};
};

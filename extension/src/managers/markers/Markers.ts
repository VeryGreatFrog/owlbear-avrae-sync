import type { Item } from "@owlbear-rodeo/sdk";
import { getPluginId, isPlainObject } from "../../helper";

// Everything which is drawn on tokens has this in its metadata, also in rooms from before
const markerKey = getPluginId("metadata");

export type MarkerKind = "isHealth" | "isHealthStatus" | "isDowned" | "isArmorClass" | "isCondition" | "isCurrentTurn";

/** The metadata for something which is drawn on a token */
export const createMarker = (kind: MarkerKind, extra: { deadCombatant?: string } = {}) => ({ [markerKey]: { [kind]: true, ...extra } });

/** What an item shows on a token, or nothing when this extension did not draw it */
export const getMarker = (item: Item) => {
	const marker = item.metadata[markerKey];
	return isPlainObject(marker) ? marker : undefined;
};

export const isMarker = (item: Item) => getMarker(item) !== undefined;

/** The combatant whose death this item shows, if it is a dead marker */
export const getDeadCombatant = (item: Item) => {
	const name = getMarker(item)?.deadCombatant;
	return typeof name === "string" ? name : undefined;
};

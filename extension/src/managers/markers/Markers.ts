import type { Item, Metadata } from "@owlbear-rodeo/sdk";
import { getPluginId, isPlainObject } from "../../helper";

// Everything which is drawn on tokens has this in its metadata, also in rooms from before
const markerKey = getPluginId("metadata");

export type MarkerKind = "isHealth" | "isHealthStatus" | "isDowned" | "isArmorClass" | "isCondition" | "isCurrentTurn";

/** What an icon or badge stands for, which the menu of the token explains */
export interface ShownEffect {
	/** The place of the icon between the others on the token */
	index: number;
	/** As Avrae shows them, with their duration. Effects can share an icon. */
	effects: string[];
	/** The path of the icon in the public folder */
	icon?: string;
	letters?: string;
}

/**
 * The metadata for something which is drawn on a token. Nothing in it can be `undefined`, not even deeper down:
 * Owlbear then puts the marker back in its old place when the token is moved. Going through JSON leaves those out.
 */
export const createMarker = (kind: MarkerKind, extra: { deadCombatant?: string; effect?: ShownEffect } = {}): Metadata =>
	JSON.parse(JSON.stringify({ [markerKey]: { [kind]: true, ...extra } })) as Metadata;

/** What an item shows on a token, or nothing when this extension did not draw it */
export const getMarker = (item: Item) => {
	const marker = item.metadata[markerKey];
	return isPlainObject(marker) ? marker : undefined;
};

/** The metadata of a marker with something added to it */
export const addToMarker = (item: Item, extra: Record<string, unknown>) => ({ ...item.metadata, [markerKey]: { ...getMarker(item), ...extra } });

export const isMarker = (item: Item) => getMarker(item) !== undefined;

/** What this item stands for, if it is the icon or badge of an effect */
export const getShownEffect = (item: Item): ShownEffect | undefined => {
	const effect = getMarker(item)?.effect;
	if (!isPlainObject(effect) || !Array.isArray(effect.effects))
		return undefined;
	const { index, effects, icon, letters } = effect;
	return {
		index: typeof index === "number" ? index : 0,
		effects: effects.filter(name => typeof name === "string"),
		icon: typeof icon === "string" ? icon : undefined,
		letters: typeof letters === "string" ? letters : undefined
	};
};

/** The combatant whose death this item shows, if it is a dead marker */
export const getDeadCombatant = (item: Item) => {
	const name = getMarker(item)?.deadCombatant;
	return typeof name === "string" ? name : undefined;
};

/* Notices tokens of which the markers have to be drawn again, because of something that happened in the scene */
import type { Image, Item } from "@owlbear-rodeo/sdk";
import { findLeftBehind } from "../markers/MarkerPlaces";
import { getTokenName, isCharacterToken } from "../tokens/Tokens";

/** What is remembered about every character token, by item ID */
interface KnownTokens {
	/** What it can be linked by */
	names: Map<string, string>;
	/** Combatants are automatically matched to these. A token without one goes by its item name, but is not matched. */
	labels: Map<string, string>;
	sizes: Map<string, string>;
}

// Everything which determines how large a token is on the map
const getSizeKey = ({ scale, image, grid }: Image) => [scale.x, scale.y, image.width, image.height, grid.dpi].join();

export const readTokens = (items: Item[]): KnownTokens => {
	const tokens = items.filter(isCharacterToken);
	return {
		names: new Map(tokens.map(item => [item.id, getTokenName(item)])),
		labels: new Map(tokens.map(item => [item.id, item.text.plainText])),
		sizes: new Map(tokens.map(item => [item.id, getSizeKey(item)]))
	};
};

/** The IDs of the tokens which were added, and of those which were renamed or resized */
export const compareTokens = (before: KnownTokens, now: KnownTokens) => {
	const ids = [...now.names.keys()];
	const isChanged = (id: string) => [
		[before.labels, now.labels],
		[before.names, now.names],
		[before.sizes, now.sizes]
	].some(([old, current]) => old?.get(id) !== current?.get(id));
	return {
		added: ids.filter(id => !before.names.has(id)),
		changed: ids.filter(id => before.names.has(id) && isChanged(id))
	};
};

// Markers which were left behind by their token, and are already being drawn again
let knownLeftBehind = new Set<string>();

/** The IDs of the tokens which were moved without everything that is drawn on them. Only once per marker, in case drawing it again does not help. */
export const findNewLeftBehind = (items: Item[]) => {
	const leftBehind = [...findLeftBehind(items)];
	const found = leftBehind.filter(([, markerIds]) => markerIds.some(id => !knownLeftBehind.has(id))).map(([id]) => id);
	knownLeftBehind = new Set(leftBehind.flatMap(([, markerIds]) => markerIds));
	return found;
};

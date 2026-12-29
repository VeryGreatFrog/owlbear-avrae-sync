/* Keeps track of where tokens stopped during a turn. The path of a token starts where the turn did, and every stop after it ends a segment. */
import type { Image, Metadata, Vector2 } from "@owlbear-rodeo/sdk";
import { getPluginId, isPlainObject } from "../helper";

const pathsKey = getPluginId("turnPaths");
const undoKey = getPluginId("undoneMove");

/** The paths of the current turn, which the GM's extension saves in the scene */
export interface TurnPaths {
	turn: string;
	/** By item ID */
	paths: Record<string, Vector2[]>;
	/** Which undo of a token is already in its path, by item ID */
	undone: Record<string, number>;
}

/** Set on a token in the same change which moves it back, so that it is not seen as another move. A player can do that without the GM. */
interface Undo {
	turn: string;
	/** When it was, to tell it from the one before it */
	at: number;
	/** How many points of the path are left */
	keep: number;
}

const isPosition = (value: unknown): value is Vector2 =>
	isPlainObject(value) && Number.isFinite(value.x) && Number.isFinite(value.y);

export const noPaths: TurnPaths = { turn: "", paths: {}, undone: {} };

export const parsePaths = (metadata: Metadata): TurnPaths => {
	const saved = metadata[pathsKey];
	if (!isPlainObject(saved) || typeof saved.turn !== "string" || !isPlainObject(saved.paths) || !isPlainObject(saved.undone))
		return noPaths;
	const paths = Object.entries(saved.paths).filter((entry): entry is [string, Vector2[]] =>
		Array.isArray(entry[1]) && entry[1].length > 0 && entry[1].every(isPosition));
	const undone = Object.entries(saved.undone).filter((entry): entry is [string, number] => typeof entry[1] === "number");
	return { turn: saved.turn, paths: Object.fromEntries(paths), undone: Object.fromEntries(undone) };
};

export const createPathsMetadata = (paths: TurnPaths): Metadata => ({ [pathsKey]: paths });

export const createUndoMetadata = (undo: Undo): Metadata => ({ [undoKey]: undo });

const parseUndo = ({ metadata }: Image): Undo | undefined => {
	const undo = metadata[undoKey];
	if (!isPlainObject(undo) || typeof undo.turn !== "string" || typeof undo.at !== "number" || typeof undo.keep !== "number")
		return undefined;
	return { turn: undo.turn, at: undo.at, keep: undo.keep };
};

const isSamePlace = (a: Vector2, b: Vector2) => Math.hypot(a.x - b.x, a.y - b.y) <= 1;

/** Bring a saved path up to date with where the token is now */
const followToken = (token: Image, path: Vector2[], undone: number | undefined, turn: string) => {
	const undo = parseUndo(token);
	const isNewUndo = undo?.turn === turn && undo.at !== undone;
	const kept = isNewUndo ? path.slice(0, Math.max(1, undo.keep)) : path;
	const position = { x: token.position.x, y: token.position.y };
	return {
		path: isSamePlace(kept[kept.length - 1], position) ? kept : [...kept, position],
		undone: isNewUndo ? undo.at : undone
	};
};

/** The paths of these tokens as they are now. Tokens without a path start one where they are. */
export const updatePaths = (saved: TurnPaths, turn: string, tokens: Image[]): TurnPaths => {
	const known: TurnPaths = saved.turn === turn ? saved : { turn, paths: {}, undone: {} };
	const updated: TurnPaths = { turn, paths: { ...known.paths }, undone: { ...known.undone } };
	for (const token of tokens) {
		const { path, undone } = followToken(token, known.paths[token.id] ?? [{ x: token.position.x, y: token.position.y }], known.undone[token.id], turn);
		updated.paths[token.id] = path;
		if (undone !== undefined)
			updated.undone[token.id] = undone;
	}
	return updated;
};

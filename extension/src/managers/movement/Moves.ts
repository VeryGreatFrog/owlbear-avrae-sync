/* Reads the moves of the current turn, and saves them in the scene. Decides which of them this person gets to see and can take back. */
import type { Image, Item, Vector2 } from "@owlbear-rodeo/sdk";
import type { TurnPaths } from "./MovementPaths";
import OBR from "@owlbear-rodeo/sdk";
import { isPlayerGM } from "../../helper";
import drawer from "../combat/Drawer";
import tokenManager from "../combat/TokenManager";
import { isVisible } from "../map/MapImage";
import { MapUnavailableError } from "../map/MapScene";
import { createSightCheck } from "../map/PlayerSight";
import room from "../room/RoomSettings";
import nameLinks from "../tokens/NameLinks";
import { isCharacterToken } from "../tokens/Tokens";
import { createPathsMetadata, noPaths, parsePaths, updatePaths } from "./MovementPaths";

interface Move {
	token: Image;
	/** Where the turn started, and every stop after it */
	path: Vector2[];
}

/** Which turn it is as text, or empty without one or when movement is not tracked in this room. Members can leave a group during its turn, so that goes by the name of the group. */
export const getTurn = () => {
	const { currentCombatants, combatStatus, combatId, round } = tokenManager;
	const names = currentCombatants.map(({ name, group }) => group ?? name);
	return room.tracksMovement && combatStatus === "active" && names.length > 0 ? JSON.stringify([room.channelId, combatId, round, ...new Set(names)]) : "";
};

const isCurrentToken = (token: Image) => {
	const { combatants } = tokenManager;
	const name = nameLinks.findCombatantName(token, Object.keys(combatants));
	return name !== undefined && combatants[name]?.isCurrentTurn === true;
};

// The tokens which this player moved during a turn. Owlbear only remembers who changed a token last, which is the GM after they undo a move.
const movedByMe = { turn: "", ids: new Set<string>() };

/** Whether a player made a token, or was the last to move it, so they know where it is */
const isOwn = ({ createdUserId, lastModifiedUserId }: Image, playerId: string) => [createdUserId, lastModifiedUserId].includes(playerId);

/** Leave out the moves which would tell players about something they can't see: the whole path has to be out of the fog, except for their own tokens */
const keepSeen = async (moves: Move[], items: Item[], playerId: string) => {
	const byId = new Map(items.map(item => [item.id, item]));
	const visible = moves.filter(({ token }) => isVisible(token, byId));
	if (visible.every(({ token }) => isOwn(token, playerId)))
		return visible;
	try {
		const canSee = await createSightCheck();
		return visible.filter(({ token, path }) => isOwn(token, playerId) || path.every(position => canSee({ ...token, position })));
	}
	catch (error) {
		if (!(error instanceof MapUnavailableError))
			throw error;
		return visible.filter(({ token }) => isOwn(token, playerId));
	}
};

/** The tokens whose turn it is */
const getCurrentTokens = (items: Item[]) => getTurn() === "" ? [] : items.filter(isCharacterToken).filter(isCurrentToken);

// What this extension saw itself, for when nobody can save it in the scene
let ownPaths = noPaths;
// The turn in which Owlbear did not let this person save the paths. Their own are then newer than the saved ones.
let refusedTurn: string | undefined;

const savePaths = async (paths: TurnPaths) => {
	try {
		await OBR.scene.setMetadata(createPathsMetadata(paths));
		refusedTurn = undefined;
	}
	catch (error) {
		console.error("Could not save the movement in the scene", error);
		refusedTurn = paths.turn;
	}
};

/** The paths to go on with. The saved ones are the same for everyone, so those go first. */
const getKnownPaths = (saved: TurnPaths, turn: string) => {
	const isSavedUsable = saved.turn === turn && refusedTurn !== turn;
	return isSavedUsable || ownPaths.turn !== turn ? saved : ownPaths;
};

/** The moves of this turn as they are now */
const readMoves = async (items: Item[]) => {
	const saved = parsePaths(await OBR.scene.getMetadata());
	const turn = getTurn();
	const tokens = getCurrentTokens(items);
	const current = updatePaths(getKnownPaths(saved, turn), turn, tokens);
	if (turn !== "")
		ownPaths = current;
	// Without a turn it can also be an outage or an unpinned message, after which the same turn goes on
	const isOver = tokenManager.combatStatus === "ended" || !room.tracksMovement;
	const canSave = turn !== "" || (isOver && saved.turn !== "");
	if (drawer.isChosen && canSave && refusedTurn !== turn && JSON.stringify(current) !== JSON.stringify(saved))
		await savePaths(current);

	const moves = tokens.map((token): Move => ({ token, path: current.paths[token.id] ?? [] })).filter(({ path }) => path.length > 1);
	return { turn, moves };
};

/** The moves which this person gets to see, and the ones among them which they can take back */
export const readOwnMoves = async () => {
	const [isGM, playerId, items] = await Promise.all([isPlayerGM(), OBR.player.getId(), OBR.scene.items.getItems()]);
	const { turn, moves } = await readMoves(items);
	if (isGM)
		return { turn, shown: moves, undoable: moves };

	if (movedByMe.turn !== turn)
		Object.assign(movedByMe, { turn, ids: new Set() });
	moves.filter(({ token }) => token.lastModifiedUserId === playerId).forEach(({ token }) => movedByMe.ids.add(token.id));
	const shown = await keepSeen(moves, items, playerId);
	return { turn, shown, undoable: shown.filter(({ token }) => isOwn(token, playerId) || movedByMe.ids.has(token.id)) };
};

/** Start the moves of this turn again from where the tokens are now */
export const forgetMoves = async () => {
	const tokens = getCurrentTokens(await OBR.scene.items.getItems());
	ownPaths = updatePaths(noPaths, getTurn(), tokens);
	await savePaths(ownPaths);
};

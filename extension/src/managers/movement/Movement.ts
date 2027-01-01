/*
 * Shows how far the tokens of the current turn have moved, in a segment per move, and lets people take segments back.
 * One person's extension saves the paths in the scene, a player's when there is no GM. Everyone draws their own lines, so that players only get those of what they can see.
 */
import type { Image, Item, Vector2 } from "@owlbear-rodeo/sdk";
import type { TurnPaths } from "./MovementPaths";
import OBR from "@owlbear-rodeo/sdk";
import { reactive, watch } from "vue";
import { createQueue, getPluginId, isPlayerGM } from "../../helper";
import room from "../ChannelConnection";
import drawer from "../combat/Drawer";
import tokenManager from "../combat/TokenManager";
import { isVisible } from "../map/MapImage";
import { MapUnavailableError } from "../map/MapScene";
import { createSightCheck } from "../map/PlayerSight";
import nameLinks from "../tokens/NameLinks";
import { getDisplayName, isCharacterToken } from "../tokens/Tokens";
import { noteUse } from "../Uses";
import { measurePath } from "./Distances";
import { drawPaths } from "./MovementLines";
import { createPathsMetadata, createUndoMetadata, noPaths, parsePaths, updatePaths } from "./MovementPaths";

const undoMenuId = getPluginId("undoMove");

// How long tokens have to stand still before it counts as a stop, as a move can take a few quick steps
const updateDelayMs = 500;

interface Move {
	token: Image;
	/** Where the turn started, and every stop after it */
	path: Vector2[];
}

/** A token of which this person can take back the moves */
export interface UndoableMove {
	id: string;
	name: string;
	/** The distance of each segment. On some grids that can't be measured. */
	distances: (string | undefined)[];
	total?: string;
}

const movement = reactive({
	undoable: [] as UndoableMove[]
});

export default movement;

/** Which turn it is as text, or empty without one or when movement is not tracked in this room. Members can leave a group during its turn, so that goes by the name of the group. */
const getTurn = () => {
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
const readOwnMoves = async () => {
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

const update = async () => {
	if (!await OBR.scene.isReady()) {
		movement.undoable = [];
		return;
	}
	const { shown, undoable } = await readOwnMoves();
	if (shown.length > 0)
		noteUse("movement");
	const undoableIds = undoable.map(({ token }) => token.id);
	const measured = await Promise.all(shown.map(async ({ token, path }) => ({ token, measuredPath: await measurePath(token, path) })));
	movement.undoable = measured.filter(({ token }) => undoableIds.includes(token.id)).map(({ token, measuredPath: { distances, total } }) => ({
		id: token.id,
		name: getDisplayName(token),
		distances,
		total
	}));
	await drawPaths(measured.map(({ measuredPath }) => measuredPath));
};

// Updates run one at a time, as overlapping ones would both draw a line
const updateQueue = createQueue();
let updateTimer: ReturnType<typeof setTimeout> | undefined;

const queueUpdate = async () => {
	clearTimeout(updateTimer);
	await updateQueue(update).catch(error => console.error("Could not show the movement", error));
};

const queueUpdateSoon = () => {
	clearTimeout(updateTimer);
	updateTimer = setTimeout(() => void queueUpdate(), updateDelayMs);
};

/** How many segments to keep of a token which has this many, or nothing to leave it where it is */
type ChooseSegments = (id: string, segments: number) => number | undefined;

/** Put tokens of the current turn back to an earlier stop. The GM can do this for all of them, and players for their own. */
const moveBack = async (choose: ChooseSegments) => {
	try {
		if (!await OBR.scene.isReady())
			return;
		// Never move a token whose turn ended in the meantime
		const shownTurn = getTurn();
		await tokenManager.fetchInitiative();
		const { turn, undoable } = await readOwnMoves();
		if (turn === "" || turn !== shownTurn) {
			await OBR.notification.show("The turn just changed, so nothing was moved.", "WARNING");
			return;
		}
		const targets = new Map<string, { keep: number; position: Vector2 }>();
		for (const { token, path } of undoable) {
			const segments = choose(token.id, path.length - 1);
			if (segments === undefined || segments >= path.length - 1)
				continue;
			const position = path[segments];
			if (position)
				targets.set(token.id, { keep: segments + 1, position });
		}
		if (targets.size === 0)
			return;
		const at = Date.now();
		await OBR.scene.items.updateItems<Image>([...targets.keys()], (drafts) => {
			for (const draft of drafts) {
				const { keep, position } = targets.get(draft.id)!;
				draft.position = { x: position.x, y: position.y };
				draft.metadata = { ...draft.metadata, ...createUndoMetadata({ turn, at, keep }) };
			}
		});
		await queueUpdate();
	}
	catch (error) {
		console.error("Could not undo the move", error);
		await OBR.notification.show("Could not undo the move. You may not be allowed to move this token.", "ERROR");
	}
};

// Someone can click a few times quickly, and every click has to see what the one before it did
const undoQueue = createQueue();

const undoMoves = async (choose: ChooseSegments) => undoQueue(async () => moveBack(choose));

/** Take back a segment of a token and everything after it. The first one has index 0. */
export const undoFrom = async (tokenId: string, index: number) => undoMoves(id => id === tokenId ? index : undefined);

/** Take back only the last segment of each of these tokens */
export const undoLastMoves = async (tokenIds: string[]) => undoMoves((id, segments) => tokenIds.includes(id) ? segments - 1 : undefined);

/** Put all tokens of a group back where the turn started */
export const undoAllMoves = async () => undoMoves(() => 0);

/** Forget the moves of this turn for everyone. The tokens stay where they are, and what they move after this counts again. */
export const clearMovement = async () => {
	// Not during an update, as that could save the old moves again
	await updateQueue(async () => {
		if (!await OBR.scene.isReady())
			return;
		const tokens = getCurrentTokens(await OBR.scene.items.getItems());
		ownPaths = updatePaths(noPaths, getTurn(), tokens);
		await savePaths(ownPaths);
	}).catch(error => console.error("Could not clear the movement", error));
	await queueUpdate();
};

/** Only add the button to the menu of tokens where it does something */
const updateMenu = async (ids: string[]) => {
	await OBR.contextMenu.remove(undoMenuId);
	if (ids.length === 0)
		return;
	await OBR.contextMenu.create({
		id: undoMenuId,
		icons: [{
			icon: "/icons/undo.svg",
			label: "Undo last move",
			filter: { every: ids.map(id => ({ key: "id", value: id, coordinator: "||" })) }
		}],
		onClick: ({ items }) => void undoLastMoves(items.map(({ id }) => id))
	});
};

const menuQueue = createQueue();

export const initMovement = () => {
	watch(() => movement.undoable.map(({ id }) => id).sort().join(), (ids) => {
		menuQueue(async () => updateMenu(ids === "" ? [] : ids.split(",")))
			.catch(error => console.error("Could not change the menu of the tokens", error));
	});
	// Every fetch gives new combatants, also when only the turn changed. Whoever has to save the paths now may have seen more than is saved.
	watch(() => [drawer.isChosen, tokenManager.combatants, tokenManager.combatStatus, nameLinks.links, room.tracksMovement], () => void queueUpdate());
	OBR.scene.onReadyChange(() => void queueUpdate());
	OBR.scene.items.onChange(queueUpdateSoon);
	OBR.scene.onMetadataChange(queueUpdateSoon);
	OBR.scene.grid.onChange(queueUpdateSoon);
	OBR.scene.fog.onChange(queueUpdateSoon);

	let role = "";
	OBR.player.onChange((player) => {
		if (player.role !== role)
			queueUpdateSoon();
		role = player.role;
	});
	void queueUpdate();
};

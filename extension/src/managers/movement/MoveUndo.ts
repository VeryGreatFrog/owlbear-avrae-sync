/* Takes back moves of the current turn, from the extension window and from the menu of a token */
import type { Image } from "@owlbear-rodeo/sdk";
import OBR from "@owlbear-rodeo/sdk";
import { watch } from "vue";
import { createQueue, getPluginId } from "../../helper";
import tokenManager from "../combat/TokenManager";
import movement, { updateMovement } from "./Movement";
import { createUndoMetadata } from "./MovementPaths";
import { getTurn, readOwnMoves } from "./Moves";

const undoMenuId = getPluginId("undoMove");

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
		const targets = new Map(undoable.flatMap(({ token, path }) => {
			const segments = choose(token.id, path.length - 1);
			const position = segments === undefined || segments >= path.length - 1 ? undefined : path[segments];
			return segments === undefined || !position ? [] : [[token.id, { keep: segments + 1, position }] as const];
		}));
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
		await updateMovement();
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

export const initUndoMenu = () => {
	watch(() => movement.undoable.map(({ id }) => id).sort().join(), (ids) => {
		menuQueue(async () => updateMenu(ids === "" ? [] : ids.split(",")))
			.catch(error => console.error("Could not change the menu of the tokens", error));
	});
};

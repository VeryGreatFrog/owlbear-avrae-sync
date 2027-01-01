/*
 * Shows how far the tokens of the current turn have moved, in a segment per move.
 * One person's extension saves the paths in the scene, a player's when there is no GM. Everyone draws their own lines, so that players only get those of what they can see.
 */
import OBR from "@owlbear-rodeo/sdk";
import { reactive, watch } from "vue";
import { createQueue } from "../../helper";
import drawer from "../combat/Drawer";
import tokenManager from "../combat/TokenManager";
import room from "../room/RoomSettings";
import { noteUse } from "../room/Uses";
import nameLinks from "../tokens/NameLinks";
import { getDisplayName } from "../tokens/Tokens";
import { measurePath } from "./Distances";
import { drawPaths } from "./MovementLines";
import { forgetMoves, readOwnMoves } from "./Moves";

// How long tokens have to stand still before it counts as a stop, as a move can take a few quick steps
const updateDelayMs = 500;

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

/** Draw the moves as they are now */
export const updateMovement = async () => {
	clearTimeout(updateTimer);
	await updateQueue(update).catch(error => console.error("Could not show the movement", error));
};

const updateSoon = () => {
	clearTimeout(updateTimer);
	updateTimer = setTimeout(() => void updateMovement(), updateDelayMs);
};

/** Forget the moves of this turn for everyone. The tokens stay where they are, and what they move after this counts again. */
export const clearMovement = async () => {
	// Not during an update, as that could save the old moves again
	await updateQueue(async () => {
		if (await OBR.scene.isReady())
			await forgetMoves();
	}).catch(error => console.error("Could not clear the movement", error));
	await updateMovement();
};

export const initMovement = () => {
	// Every fetch gives new combatants, also when only the turn changed. Whoever has to save the paths now may have seen more than is saved.
	watch(() => [drawer.isChosen, tokenManager.combatants, tokenManager.combatStatus, nameLinks.links, room.tracksMovement], () => void updateMovement());
	OBR.scene.onReadyChange(() => void updateMovement());
	OBR.scene.items.onChange(updateSoon);
	OBR.scene.onMetadataChange(updateSoon);
	OBR.scene.grid.onChange(updateSoon);
	OBR.scene.fog.onChange(updateSoon);

	let role = "";
	OBR.player.onChange((player) => {
		if (player.role !== role)
			updateSoon();
		role = player.role;
	});
	void updateMovement();
};

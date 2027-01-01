/*
 * Decides whose extension draws on the tokens, as everything would be added more than once if several did.
 * That is one of the GMs, or one of the players while there is no GM in the room.
 */
import type { Permission, Player } from "@owlbear-rodeo/sdk";
import OBR from "@owlbear-rodeo/sdk";
import { reactive } from "vue";
import { createQueue } from "../../helper";

// The markers are in these layers. The GM can take these permissions away from all players of a room at once.
const neededPermissions: Permission[] = ["ATTACHMENT_CREATE", "ATTACHMENT_DELETE", "TEXT_CREATE", "TEXT_DELETE"];
// Whoever takes over waits, so that the one before them can finish what they were drawing. A player waits longer,
// as a GM who reloads the page, or opens the room at the same moment, should not have to share the work with them.
const takeOverDelaysMs = { GM: 1000, PLAYER: 3000 };
// How long to wait after Owlbear refused what a player drew
const refusedDelayMs = 60_000;

const drawer = reactive({
	/** Whether the extension of this person draws on the tokens */
	isActive: false,
	/** Whether this person is the one who would draw, also when the room does not let them. Unlike drawing, this has no wait in it. */
	isChosen: false,
	/** Whether anyone in the room can. It is true until that is known. */
	isAvailable: true
});

export default drawer;

let isRefused = false;
let takeOverTimer: ReturnType<typeof setTimeout> | undefined;

/** Every extension has to come to the same answer, so go by something which they all know */
const isFirst = (ownId: string, others: Player[]) => others.every(({ connectionId }) => ownId <= connectionId);

/** Choose again. Returns after how long this person should take over if nothing changes, or nothing when they should not. */
const choose = async (hasWaited: boolean) => {
	const [role, ownId, others, permissions] = await Promise.all([
		OBR.player.getRole(),
		OBR.player.getConnectionId(),
		OBR.party.getPlayers(),
		OBR.room.getPermissions()
	]);
	const otherGMs = others.filter(other => other.role === "GM");
	const hasGM = role === "GM" || otherGMs.length > 0;
	const canPlayersDraw = !isRefused && neededPermissions.every(permission => permissions.includes(permission));
	drawer.isAvailable = hasGM || canPlayersDraw;

	drawer.isChosen = role === "GM" ? isFirst(ownId, otherGMs) : !hasGM && isFirst(ownId, others);
	const canDraw = drawer.isChosen && (role === "GM" || canPlayersDraw);
	drawer.isActive = canDraw && (drawer.isActive || hasWaited);
	return canDraw && !drawer.isActive ? takeOverDelaysMs[role] : undefined;
};

// Answers which arrive in another order would leave an old choice in place
const queue = createQueue();

const update = async (hasWaited = false) => {
	try {
		const delayMs = await queue(async () => choose(hasWaited));
		if (delayMs === undefined) {
			clearTimeout(takeOverTimer);
			takeOverTimer = undefined;
			return;
		}
		takeOverTimer ??= setTimeout(() => {
			takeOverTimer = undefined;
			void update(true);
		}, delayMs);
	}
	catch (error) {
		console.error("Could not choose who draws on the tokens", error);
	}
};

/** Let go of the tokens for a while, because Owlbear did not accept what this player drew */
export const pauseDrawing = async () => {
	isRefused = true;
	setTimeout(() => {
		isRefused = false;
		void update();
	}, refusedDelayMs);
	await update();
};

export const initDrawer = async () => {
	OBR.party.onChange(() => void update());
	OBR.player.onChange(() => void update());
	OBR.room.onPermissionsChange(() => void update());
	await update();
};

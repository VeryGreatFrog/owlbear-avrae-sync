import type { InitiativeState } from "./initiative.js";
import { app } from "../app/app.js";
import { broadcastInit, getIO } from "../app/socket.js";
import { activeOnly, collections, trackedMessageCache } from "./database.js";
import { isLikelyPlayer, readInitiative, toResponse } from "./initiative.js";

/** The player who has a combatant, according to Avrae */
export interface Controller {
	name: string;
	userId: string;
}

export interface InitData {
	content: string;
	lastUpdated: number;
	guildId: string;
	channelId: string;
	messageId: string;
	channelName: string;
	categoryName: string;
	/** Only set once the combat ended. It is kept until the next combat in the channel. */
	endedAt?: number;
	/** The combatants, including what Avrae left out of the message */
	state?: InitiativeState;
	/** Who has which combatant, as far as Avrae said so in this combat */
	controllers?: Controller[];
}

// Changes build on the state before them, so they have to run one at a time
let changeQueue: Promise<void> = Promise.resolve();

const enqueue = async (change: () => Promise<void>) => {
	changeQueue = changeQueue.then(change).catch(error => console.error("Could not change the initiative: ", error));
	return changeQueue;
};

type TurnListener = (channelId: string) => void;
const turnListeners: TurnListener[] = [];

/** Run something when the turn changes in a combat */
export const onTurn = (listener: TurnListener) => {
	turnListeners.push(listener);
};

/** Initiatives which were saved before the state, or the round in it, was tracked are read from their message */
const getState = ({ content, state }: InitData) => state?.round !== undefined ? state : readInitiative(content, state);

const getCurrentNames = ({ combatants }: InitiativeState) => combatants.filter(({ isCurrentTurn }) => isCurrentTurn).map(({ name }) => name);

/** The round and whose turn it is, as text which can be compared. Empty when it is nobody's turn. */
const describeTurn = (state: InitiativeState) => {
	const names = getCurrentNames(state);
	return names.length > 0 ? JSON.stringify([state.round, ...names]) : "";
};

/** Start tracking a pinned initiative message, in place of the one before it in this channel */
export const insertInit = async (init: Pick<InitData, "channelId" | "channelName" | "categoryName" | "messageId" | "guildId" | "content">) =>
	enqueue(async () => {
		const { channelId, messageId, content } = init;
		const known = await collections.activeInits?.find({ channelId }).toArray() ?? [];
		// A channel has one combat at a time, so an older message, or one which already ended, was only pinned again
		if (known.some(other => BigInt(other.messageId) > BigInt(messageId) || (other.messageId === messageId && other.endedAt !== undefined)))
			return;

		// Avrae moves a running combat to a new message when the initiative is rerolled
		const previous = known.find(({ endedAt }) => endedAt === undefined);
		const state = readInitiative(content, previous ? getState(previous) : undefined);
		await collections.activeInits?.insertOne({ ...init, lastUpdated: Date.now(), state, controllers: previous?.controllers });
		trackedMessageCache.add(messageId);

		await collections.activeInits?.deleteMany({ _id: { $in: known.map(({ _id }) => _id) } });
		known.filter(other => other.messageId !== messageId).forEach(other => trackedMessageCache.delete(other.messageId));
		broadcastInit(channelId);
	});

/** Read a new version of a tracked message */
export const updateInit = async (messageId: string, content: string) =>
	enqueue(async () => {
		const active = { messageId, ...activeOnly };
		const current = await collections.activeInits?.findOne(active);
		if (!current)
			return;
		const before = getState(current);
		const state = readInitiative(content, before);
		await collections.activeInits?.updateMany(active, { $set: { content, state } });
		broadcastInit(current.channelId);
		const turn = describeTurn(state);
		if (turn !== "" && turn !== describeTurn(before))
			turnListeners.forEach(listener => listener(current.channelId));
	});

/**
 * Remember that the combat in a channel ended, so that the extension also finds out when it was not open at the time.
 * Only for combats which certainly ended, as this clears the tokens.
 * @param channelId The channel of the combat
 * @param saidInId The message which says so. A combat which started after it is another one.
 */
export const endInit = async (channelId: string, saidInId: string) =>
	enqueue(async () => {
		const current = await collections.activeInits?.findOne({ channelId, ...activeOnly });
		if (!current || BigInt(current.messageId) > BigInt(saidInId))
			return;
		await collections.activeInits?.updateMany({ messageId: current.messageId }, { $set: { endedAt: Date.now(), content: "" }, $unset: { state: "", controllers: "" } });
		trackedMessageCache.delete(current.messageId);
		broadcastInit(channelId);
		getIO().emit("updateGuild", current.guildId);
	});

/** Remember who has which combatant, until the combat ends */
export const learnControllers = async (channelId: string, controllers: Controller[]) =>
	enqueue(async () => {
		const active = { channelId, ...activeOnly };
		const known = (await collections.activeInits?.findOne(active))?.controllers ?? [];
		const names = controllers.map(({ name }) => name);
		await collections.activeInits?.updateOne(active, { $set: { controllers: [...known.filter(({ name }) => !names.includes(name)), ...controllers] } });
	});

/** Stop tracking a message which was unpinned. That does not mean the combat ended, so the tokens stay as they are. */
export const untrackInit = async (messageId: string) =>
	enqueue(async () => {
		await collections.activeInits?.deleteMany({ messageId, ...activeOnly });
		trackedMessageCache.delete(messageId);
	});

/** The round and whose turn it is in the combat of a channel, or nothing when there is no combat */
export const getActiveTurn = async (channelId: string) => {
	const current = await collections.activeInits?.findOne({ channelId, ...activeOnly });
	if (!current)
		return undefined;
	const state = getState(current);
	const { round = 0, combatants } = state;
	return {
		round,
		names: getCurrentNames(state),
		guildId: current.guildId,
		messageId: current.messageId,
		// Only who is listed by name in the message, which everyone in the channel can read
		combatants: combatants
			.filter(({ groupSize, isHidden }) => groupSize === undefined && !isHidden)
			.map(combatant => ({ name: combatant.name, isPlayer: isLikelyPlayer(combatant) })),
		controllers: current.controllers ?? []
	};
};

/** Has to be called after the middleware is loaded, as this route needs the rate limit and the security headers */
export const initApi = () => {
	app.get("/api/getInit/:id", async (req, res) => {
		try {
			const init = await collections.activeInits?.findOne({ channelId: req.params.id, channelName: { $ne: "" } });
			if (!init)
				res.json({ error: "No initiative for that channel found" });
			else if (init.endedAt !== undefined)
				res.json({ ended: true });
			else
				res.json(toResponse(getState(init)));
		}
		catch (error) {
			console.error("Could not get the initiative: ", error);
			res.status(500).json({ error: "Unknown server error occurred, please try again." });
		}
	});
};

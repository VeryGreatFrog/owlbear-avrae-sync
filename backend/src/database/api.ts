import type { Request, Response } from "express";
import type { InitiativeState } from "./initiative.js";
import { app } from "../app/app.js";
import { broadcastInit, getIO } from "../app/socket.js";
import { collections, trackedMessageCache } from "./database.js";
import { isLikelyPlayer, readInitiative, toResponse } from "./initiative.js";

/** The player who has a combatant, according to Avrae */
export interface Controller {
	name: string;
	userId: string;
}

export interface initData {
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
	changeQueue = changeQueue.then(change).catch(error => console.log("Could not change the initiative: ", error));
	return changeQueue;
};

type TurnListener = (channelId: string) => void;
const turnListeners: TurnListener[] = [];

/** Run something when the turn changes in a combat */
export const onTurn = (listener: TurnListener) => {
	turnListeners.push(listener);
};

const describeTurn = ({ round, combatants }: InitiativeState) => {
	const names = combatants.filter(({ isCurrentTurn }) => isCurrentTurn).map(({ name }) => name);
	return names.length > 0 ? JSON.stringify([round, ...names]) : "";
};

/** Start tracking a pinned initiative message, in place of the one before it in this channel */
export async function insertInit(channelId: string, channelName: string, categoryName: string, messageId: string, guildId: string, content: string) {
	return enqueue(async () => {
		const known = await collections.activeInits?.find({ channelId }).toArray() ?? [];
		// A channel has one combat at a time, so an older message, or one which already ended, was only pinned again
		if (known.some(init => BigInt(init.messageId) > BigInt(messageId) || (init.messageId === messageId && init.endedAt !== undefined)))
			return;

		// Avrae moves a running combat to a new message when the initiative is rerolled
		const previous = known.find(init => init.endedAt === undefined);
		const state = readInitiative(content, previous ? getState(previous) : undefined);
		console.log("database", "Adding new initiative to collection");
		await collections.activeInits?.insertOne({ channelId, content, messageId, channelName, categoryName, guildId, lastUpdated: Date.now(), state, controllers: previous?.controllers });
		trackedMessageCache.add(messageId);

		await collections.activeInits?.deleteMany({ _id: { $in: known.map(init => init._id) } });
		known.filter(init => init.messageId !== messageId).forEach(init => trackedMessageCache.delete(init.messageId));
		broadcastInit(channelId);
	});
}

export async function updateInit(messageId: string, content: string) {
	return enqueue(async () => {
		const active = { messageId, endedAt: { $exists: false } };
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
}

/**
 * Remember that the combat in a channel ended, so that the extension also finds out when it was not open at the time.
 * Only for combats which certainly ended, as this clears the tokens.
 * @param channelId The channel of the combat
 * @param saidInId The message which says so. A combat which started after it is another one.
 */
export async function endInit(channelId: string, saidInId: string) {
	return enqueue(async () => {
		const current = await collections.activeInits?.findOne({ channelId, endedAt: { $exists: false } });
		if (!current || BigInt(current.messageId) > BigInt(saidInId))
			return;
		await collections.activeInits?.updateMany({ messageId: current.messageId }, { $set: { endedAt: Date.now(), content: "" }, $unset: { state: "", controllers: "" } });
		trackedMessageCache.delete(current.messageId);
		broadcastInit(channelId);
		getIO().emit("updateGuild", current.guildId);
	});
}

/** Remember who has which combatant, until the combat ends */
export async function learnControllers(channelId: string, controllers: Controller[]) {
	return enqueue(async () => {
		const active = { channelId, endedAt: { $exists: false } };
		const known = (await collections.activeInits?.findOne(active))?.controllers ?? [];
		const names = controllers.map(({ name }) => name);
		await collections.activeInits?.updateOne(active, { $set: { controllers: [...known.filter(({ name }) => !names.includes(name)), ...controllers] } });
	});
}

/** Stop tracking a message which was unpinned. That does not mean the combat ended, so the tokens stay as they are. */
export async function untrackInit(messageId: string) {
	return enqueue(async () => {
		await collections.activeInits?.deleteMany({ messageId, endedAt: { $exists: false } });
		trackedMessageCache.delete(messageId);
	});
}

/** Initiatives which were saved before the state, or the round in it, was tracked are read from their message */
const getState = ({ content, state }: initData) => state?.round !== undefined ? state : readInitiative(content, state);

/** The round and whose turn it is in the combat of a channel, or nothing when there is no combat */
export async function getActiveTurn(channelId: string) {
	const current = await collections.activeInits?.findOne({ channelId, endedAt: { $exists: false } });
	if (!current)
		return undefined;
	const { round = 0, combatants } = getState(current);
	return {
		round,
		names: combatants.filter(({ isCurrentTurn }) => isCurrentTurn).map(({ name }) => name),
		guildId: current.guildId,
		messageId: current.messageId,
		// Only who is listed by name in the message, which everyone in the channel can read
		combatants: combatants
			.filter(({ groupSize, isHidden }) => groupSize === undefined && !isHidden)
			.map(combatant => ({ name: combatant.name, isPlayer: isLikelyPlayer(combatant) })),
		controllers: current.controllers ?? []
	};
}

// @ts-expect-error Shut up
app.get("/api/getInit/:id", async (req: Request, res: Response) => {
	try {
		const data = await collections.activeInits?.findOne({ channelId: req.params.id, channelName: { $ne: "" } });
		if (!data)
			return res.json({ error: "No initiative for that channel found" });
		if (data.endedAt !== undefined)
			return res.json({ ended: true });
		return res.json(toResponse(getState(data)));
	}
	catch (e) {
		console.log(e);
		return res.status(500).json({ error: "Unknown server error occured, please try again." });
	}
});

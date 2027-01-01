import type { Message } from "discord.js";
import { getIO } from "../app/socket.js";
import { collections } from "../database/database.js";
/*
 * Notices combats which were started without the alias in avrae/startAlias.ts. The bot gets their message without its text,
 * so the only sign is that Avrae pinned a message which looks empty. Without that pin nothing is reported, but combats
 * which the bot can read do not need one.
 */
import { isNewer } from "../helper.js";

// The message of every combat is empty at first, also after a reroll, so give Avrae time to fill it in
const checkDelayMs = 5000;
// Avrae edits the message at every change, so after this long the combat is most likely over
const maxAgeMs = 60 * 60 * 1000;

interface UnreadableCombat {
	guildId: string;
	channelName: string;
	messageId: string;
	editedAt: number;
}

// The last combat which can not be read, by channel ID
const unreadable = new Map<string, UnreadableCombat>();
// The IDs of the messages which are looked at again in a moment
const waiting = new Set<string>();

const getEditedAt = ({ editedTimestamp, createdTimestamp }: Message) => editedTimestamp ?? createdTimestamp;

const isRecent = (editedAt: number) => Date.now() - editedAt < maxAgeMs;

/** Whether this is a pinned message without any text, as far as the bot can see */
export const looksUnreadable = (message: Message) =>
	message.pinned && message.content === "" && isRecent(getEditedAt(message));

/** The names of the channels in a server with a combat which can not be read, by channel ID */
export const getUnreadableChannels = (guildId: string) => Object.fromEntries([...unreadable]
	.filter(([, combat]) => combat.guildId === guildId && isRecent(combat.editedAt))
	.map(([channelId, { channelName }]) => [channelId, channelName]));

/** Forget the combat in a channel which could not be read. With a message, only when it was that one. */
export const clearUnreadable = (channelId: string, messageId?: string) => {
	const known = unreadable.get(channelId);
	if (!known || (messageId !== undefined && known.messageId !== messageId))
		return;
	unreadable.delete(channelId);
	getIO().emit("updateGuild", known.guildId);
};

const check = async (message: Message, channelName: string) => {
	const { id, channelId, guildId } = message;
	const latest = await message.fetch(true);
	if (guildId === null || !looksUnreadable(latest))
		return;
	// A combat which the bot can read, or which ended, says more than an older message
	const inits = await collections.activeInits?.find({ channelId }).toArray() ?? [];
	if (inits.some(({ messageId, endedAt }) => isNewer(messageId, id) || (messageId === id && endedAt !== undefined)))
		return;
	const isKnown = unreadable.get(channelId)?.messageId === id;
	unreadable.set(channelId, { guildId, channelName, messageId: id, editedAt: getEditedAt(latest) });
	if (!isKnown) {
		console.info("A combat was started without the alias in ", channelName);
		getIO().emit("updateGuild", guildId);
	}
};

/** Look at a message again in a moment, and report it when it is still empty then */
export const queueUnreadable = (message: Message, channelName: string) => {
	if (waiting.has(message.id))
		return;
	waiting.add(message.id);
	setTimeout(() => {
		waiting.delete(message.id);
		check(message, channelName).catch(error => console.error("Could not check whether a combat can be read: ", error));
	}, checkDelayMs);
};

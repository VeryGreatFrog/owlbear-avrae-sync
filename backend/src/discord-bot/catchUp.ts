/*
 * Finds out what happened to the combats while the bot missed it, like when the backend was not running.
 * Normally Discord reports every change, but it does not repeat the ones which nobody received.
 */
import type { GuildTextBasedChannel, Message } from "discord.js";
import { avraeId, endedText, isEnded, isInitiative } from "../avrae/message.js";
import { endInit, updateInit } from "../database/combats.js";
import { activeOnly, collections } from "../database/database.js";
import { dayMs, isNewer } from "../helper.js";
import { getReadyClient, ready } from "./readyClient.js";
import { getNames, startTracking } from "./tracking.js";
import { looksUnreadable, queueUnreadable } from "./unreadable.js";

// Without a change for this long, a message is most likely from a combat which nobody ended
const abandonedAfterMs = 7 * dayMs;

const isFromAvrae = ({ author }: Message) => author.id === avraeId;

const getNewest = (messages: Message[]) => messages.reduce<Message | undefined>(
	(newest, message) => newest && isNewer(newest.id, message.id) ? newest : message,
	undefined
);

/** Get a channel in which there can be a combat. Threads which were archived are not in the cache, so those are only looked up when they had one. */
const findChannel = async (channelId: string, hasCombat: boolean) => {
	const channels = getReadyClient()?.channels;
	const channel = channels?.cache.get(channelId) ?? (hasCombat ? await channels?.fetch(channelId) : undefined);
	return channel?.isTextBased() && !channel.isDMBased() ? channel : undefined;
};

/** The messages of Avrae which are pinned. Only an extra place to look, for when the one of the combat is further back than the recent ones. */
const fetchPins = async ({ id, messages }: GuildTextBasedChannel) => {
	try {
		const { items } = await messages.fetchPins({ limit: 50 });
		return items.map(({ message }) => message).filter(isFromAvrae);
	}
	catch (error) {
		console.error(`Could not look at the pins of channel ${id}: `, error);
		return [];
	}
};

/** The message of the combat which is going on, if there is one in these messages */
const findRunning = (messages: Message[], lastEnd?: Message) => {
	// Only the newest one counts, as the messages from before a reroll look like a combat which did not end.
	// Copies from "!init list" are never edited.
	const newest = getNewest(messages.filter(({ content, editedTimestamp }) => editedTimestamp !== null && isInitiative(content)));
	return newest
		&& !isEnded(newest.content)
		&& (!lastEnd || isNewer(newest.id, lastEnd.id))
		&& Date.now() - (newest.editedTimestamp ?? 0) < abandonedAfterMs
		? newest
		: undefined;
};

/** Compare what is known about a channel with what is in Discord now */
const checkChannel = async (channelId: string) => {
	const current = await collections.activeInits?.findOne({ channelId, ...activeOnly });
	const channel = await findChannel(channelId, Boolean(current));
	if (!channel)
		return;

	const [pins, recent, tracked] = await Promise.all([
		fetchPins(channel),
		channel.messages.fetch({ limit: 100 }).then(messages => [...messages.values()].filter(isFromAvrae)),
		// A message which was deleted says nothing about the combat, so leave that one as it is
		current ? channel.messages.fetch({ message: current.messageId, force: true }).catch(() => undefined) : undefined
	]);
	const lastEnd = getNewest(recent.filter(({ content }) => content === endedText));
	const running = findRunning([...pins, ...recent], lastEnd);

	if (current && tracked && isEnded(tracked.content))
		await endInit(channelId, tracked.id);
	else if (current && lastEnd && isNewer(lastEnd.id, current.messageId))
		await endInit(channelId, lastEnd.id);
	else if (tracked && tracked.content !== current?.content && isInitiative(tracked.content))
		await updateInit(tracked.id, tracked.content);

	// Avrae also moves a running combat to a new message when the initiative is rerolled
	if (running && (!current || isNewer(running.id, current.messageId)))
		await startTracking(running);

	const empty = getNewest(pins.filter(looksUnreadable));
	if (empty)
		queueUnreadable(empty, getNames(channel).channelName);
};

// The checks which are under way, by channel ID
const checks = new Map<string, Promise<void>>();

/** Find out whether the combat in a channel changed, ended or was followed by another one. Never fails, as the last known state is still there. */
export const catchUp = async (channelId: string) => {
	const running = checks.get(channelId);
	if (running)
		return running;
	const check = ready
		.then(async () => checkChannel(channelId))
		.catch(error => console.error(`Could not catch up with channel ${channelId}: `, error))
		.finally(() => checks.delete(channelId));
	checks.set(channelId, check);
	return check;
};

/** Do the same for every combat which did not end, as far as known. This can be repeated at any time. */
export const catchUpAll = async () => {
	if (!getReadyClient())
		return;
	const inits = await collections.activeInits?.find(activeOnly, { projection: { _id: 0, channelId: 1 } }).toArray() ?? [];
	for (const channelId of new Set(inits.map(init => init.channelId)))
		await catchUp(channelId);
};

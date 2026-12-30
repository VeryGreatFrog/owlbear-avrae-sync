/*
 * Finds out what happened to the combats while the bot missed it, like when the backend was not running.
 * Normally Discord reports every change, but it does not repeat the ones which nobody received.
 */
import type { GuildTextBasedChannel, Message } from "discord.js";
import { getIO } from "@/src/app/socket.js";
import { endInit, insertInit, untrackInit, updateInit } from "@/src/database/combats.js";
import { activeOnly, collections } from "@/src/database/database.js";
import { isEnded, isInitiative } from "@/src/database/initiative.js";
import { avraeId } from "./avrae.js";
import { getReadyClient, ready } from "./readyClient.js";

// Without a change for this long, a pinned message is most likely from a combat which nobody ended
const abandonedAfterMs = 7 * 24 * 60 * 60 * 1000;

/** Avrae always says this in the channel at "!init end", also when it could not mark the initiative message */
export const endedText = "Combat ended.";

/** The names of a channel and its category, as the extension shows them */
const getNames = (channel: GuildTextBasedChannel) => channel.isThread()
	? { channelName: `#${channel.parent?.name} 🡆 #${channel.name}`, categoryName: channel.parent?.parent?.name ?? "" }
	: { channelName: `#${channel.name}`, categoryName: channel.parent?.name ?? "" };

/** Follow the combat in this message, in place of the one before it in the channel */
export const startTracking = async ({ id, content, channelId, guildId, channel }: Message) => {
	if (channel.isDMBased())
		return;
	const { channelName, categoryName } = getNames(channel);
	console.info("Combat started in ", channelName, categoryName);
	await insertInit({ channelId, channelName, categoryName, messageId: id, guildId: guildId ?? "", content });
	getIO().emit("updateGuild", guildId);
};

/** Stop following a message which is no longer pinned */
export const stopTracking = async ({ id, guildId }: Message) => {
	await untrackInit(id);
	getIO().emit("updateGuild", guildId);
};

const isNewer = (id: string, otherId: string) => BigInt(id) > BigInt(otherId);

const getNewest = (messages: Message[]) => messages.reduce<Message | undefined>(
	(newest, message) => newest && isNewer(newest.id, message.id) ? newest : message,
	undefined
);

/** Compare what is known about a channel with what is in Discord now */
const checkChannel = async (channelId: string) => {
	const current = await collections.activeInits?.findOne({ channelId, ...activeOnly });
	// Threads which were archived are not in the cache. Only look those up when they had a combat.
	const channels = getReadyClient()?.channels;
	const channel = channels?.cache.get(channelId)
		?? (current ? await channels?.fetch(channelId) : undefined);
	if (!channel?.isTextBased() || channel.isDMBased())
		return;

	const [pins, recent, tracked] = await Promise.all([
		channel.messages.fetchPins({ limit: 50 }),
		channel.messages.fetch({ limit: 100 }),
		// A message which was deleted says nothing about the combat, so leave that one as it is
		current ? channel.messages.fetch({ message: current.messageId, force: true }).catch(() => undefined) : undefined
	]);
	const lastEnd = getNewest([...recent.values()].filter(({ author, content }) => author.id === avraeId && content === endedText));
	const started = getNewest(pins.items.map(({ message }) => message).filter(message =>
		message.author.id === avraeId
		&& isInitiative(message.content)
		&& !isEnded(message.content)
		&& (!lastEnd || isNewer(message.id, lastEnd.id))
		&& Date.now() - (message.editedTimestamp ?? message.createdTimestamp) < abandonedAfterMs));

	const isReplaced = started !== undefined && (!current || isNewer(started.id, current.messageId));

	if (current && tracked && isEnded(tracked.content))
		await endInit(channelId, tracked.id);
	else if (current && lastEnd && isNewer(lastEnd.id, current.messageId))
		await endInit(channelId, lastEnd.id);
	// Avrae moves a running combat to a new message when the initiative is rerolled, so check for that before the pin
	else if (tracked && !tracked.pinned && !isReplaced)
		await stopTracking(tracked);
	else if (tracked && tracked.content !== current?.content && isInitiative(tracked.content))
		await updateInit(tracked.id, tracked.content);

	if (isReplaced)
		await startTracking(started);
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

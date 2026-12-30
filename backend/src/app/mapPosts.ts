import type { Client } from "discord.js";
import type { Pictures } from "./mapUpload.js";
import { MessageFlags } from "discord.js";
import { collections } from "../database/database.js";
import { buildMessage } from "./mapMessages.js";

// Two GMs can have the same room open, and both send a picture for the same turn
const minIntervalMs = 3000;

/** When a picture was last accepted, by channel ID */
export const lastPictures = new Map<string, number>();

/** Whether a picture was accepted so recently that another one has to wait */
export const isTooSoon = (channelId: string) => Date.now() - (lastPictures.get(channelId) ?? 0) < minIntervalMs;

export const fetchChannel = async (client: Client, channelId: string) => {
	const channel = await client.channels.fetch(channelId);
	if (!channel?.isSendable())
		throw new Error(`Channel ${channelId} can not be posted in`);
	return channel;
};

const removeMessages = async (client: Client, channelId: string, ids: (string | undefined)[]) => {
	const known = ids.filter(id => id !== undefined);
	if (known.length === 0)
		return;
	const channel = await fetchChannel(client, channelId);
	// They may have been deleted by someone else
	await Promise.all(known.map(async id => channel.messages.delete(id).catch(error => console.error("Could not remove a map message: ", error.message))));
};

/** Remember the message with the new picture, and remove the one before it and the notice that there was none */
export const replacePicture = async (client: Client, channelId: string, messageId: string) => {
	const previous = await collections.mapPictures?.findOneAndUpdate(
		{ channelId },
		{ $set: { messageId }, $unset: { noticeId: "", noticeCombatId: "" } },
		{ upsert: true }
	);
	await removeMessages(client, channelId, [previous?.messageId, previous?.noticeId])
		.catch(error => console.error("Could not remove the previous map: ", error));
};

/** Remember a message which says why there is no picture, and remove the one before it. The last picture stays. */
export const replaceNotice = async (client: Client, channelId: string, noticeId: string, noticeCombatId?: string) => {
	const previous = await collections.mapPictures?.findOneAndUpdate(
		{ channelId },
		{ $set: { noticeId, ...noticeCombatId === undefined ? {} : { noticeCombatId } } },
		{ upsert: true }
	);
	await removeMessages(client, channelId, [previous?.noticeId])
		.catch(error => console.error("Could not remove the previous notice: ", error));
};

/** Post the pictures and remove the ones before them. Editing would leave it far up in the channel, and Discord limits edits of older messages. */
export const postPictures = async (client: Client, channelId: string, pictures: Pictures, text: string) => {
	const channel = await fetchChannel(client, channelId);
	const built = buildMessage(pictures, text);
	const message = await channel.send({ ...built, flags: [MessageFlags.SuppressNotifications, ...built.flags === undefined ? [] : [built.flags]] });
	await replacePicture(client, channelId, message.id);
};

import type { GuildTextBasedChannel, Message } from "discord.js";
import { getIO } from "../app/socket.js";
import { insertInit } from "../database/combats.js";
import { clearUnreadable } from "./unreadable.js";

/** The names of a channel and its category, as the extension shows them */
export const getNames = (channel: GuildTextBasedChannel) => channel.isThread()
	? { channelName: `#${channel.parent?.name} 🡆 #${channel.name}`, categoryName: channel.parent?.parent?.name ?? "" }
	: { channelName: `#${channel.name}`, categoryName: channel.parent?.name ?? "" };

/** Follow the combat in this message, in place of the one before it in the channel */
export const startTracking = async ({ id, content, channelId, guildId, channel }: Message) => {
	if (channel.isDMBased())
		return;
	const { channelName, categoryName } = getNames(channel);
	console.info("Combat started in ", channelName, categoryName);
	await insertInit({ channelId, channelName, categoryName, messageId: id, guildId: guildId ?? "", content });
	clearUnreadable(channelId);
	getIO().emit("updateGuild", guildId);
};

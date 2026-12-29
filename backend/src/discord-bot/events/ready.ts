import type { Client } from "discord.js";
import { Events } from "discord.js";
import { endInit, updateInit } from "@/src/database/api.js";
import { activeOnly, collections } from "@/src/database/database.js";
import { isEnded } from "@/src/database/initiative.js";

interface GuildData {
	metadata: {
		guildName: string;
	};
	/** The names of the channels with a combat, by category name and channel ID */
	channels: Record<string, Record<string, string>>;
	/** The names of the channels in which the last combat ended, by channel ID */
	endedChannels: Record<string, string>;
}

// Not set until the bot is logged in
let readyClient: Client | undefined;

/** Get the channels of a server in which there is or was a combat */
export const getChannels = async (guildId: string): Promise<GuildData> => {
	console.info("Getting data for ", guildId);
	const guild = readyClient?.guilds.cache.get(guildId);
	if (!guild)
		throw new Error(`Guild with ID ${guildId} not found`);

	const inits = await collections.activeInits?.find(
		{ guildId, channelName: { $exists: true, $ne: "" } },
		{ projection: { _id: 0, channelId: 1, categoryName: 1, channelName: 1, endedAt: 1 } }
	).toArray() ?? [];
	const channels: GuildData["channels"] = {};
	const endedChannels: GuildData["endedChannels"] = {};
	for (const { channelId, categoryName, channelName, endedAt } of inits) {
		if (endedAt === undefined)
			(channels[categoryName] ??= {})[channelId] = channelName;
		else
			endedChannels[channelId] = channelName;
	}
	return { metadata: { guildName: guild.name }, channels, endedChannels };
};

/** Catch up with the combats which changed or ended while the bot was offline */
const checkTrackedMessages = async (client: Client) => {
	const inits = await collections.activeInits?.find(activeOnly).toArray() ?? [];
	for (const { channelId, messageId, content } of inits) {
		try {
			const channel = await client.channels.fetch(channelId);
			if (!channel?.isTextBased())
				continue;
			const message = await channel.messages.fetch(messageId);
			if (isEnded(message.content))
				await endInit(channelId, messageId);
			else if (message.content !== "" && message.content !== content)
				await updateInit(messageId, message.content);
		}
		catch {
			// A message which was deleted or can not be read says nothing about the combat, so leave it as it is
		}
	}
};

export default {
	name: Events.ClientReady,
	once: true,
	async execute(client: Client) {
		readyClient = client;
		await checkTrackedMessages(client).catch(error => console.error("Could not check the tracked messages: ", error));
	},
};

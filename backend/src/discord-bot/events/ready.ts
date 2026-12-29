import type { GuildTextBasedChannel } from "discord.js";
/* eslint-disable import/no-mutable-exports */
import type { ClientWithCommands } from "../client.js";
import { endInit, updateInit } from "@/src/database/api.js";
import { collections, } from "@/src/database/database.js";
import { isEnded } from "@/src/database/initiative.js";
import { Events } from "discord.js";

const removeEmptyKeys = (obj: { [key: string]: any }) => {
	for (const key in obj) {
		if (Object.keys(obj[key]).length === 0) {
			delete obj[key];
		}
	}
};

/** Catch up with the combats which changed or ended while the bot was offline */
const checkTrackedMessages = async (client: ClientWithCommands) => {
	const inits = await collections.activeInits?.find({ endedAt: { $exists: false } }).toArray() ?? [];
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

let getChannels: (guildId: string) => Promise<ChannelData>;
let isMessagePinned: (channelId: string, messageId: string) => Promise<boolean>;
export { getChannels, isMessagePinned };

export default {
	name: Events.ClientReady,
	once: true,
	async execute(client: ClientWithCommands) {
		getChannels = async (guildId: string): Promise<ChannelData> => {
			console.log("Getting data for ", guildId);
			// Fetch the guild by ID
			const guild = client.guilds.cache.get(guildId);
			if (!guild) {
				throw new Error(`Guild with ID ${guildId} not found`);
			}

			const trackedChannels = ((await collections?.activeInits?.find({ guildId, channelName: { $exists: true, $ne: "" } }, { projection: { _id: 0, channelId: 1, categoryName: 1, channelName: 1, endedAt: 1 } }).toArray()) || []);
			const result = transformData(trackedChannels.filter(({ endedAt }) => endedAt === undefined));
			removeEmptyKeys(result);
			return {
				metadata: {
					guildName: guild.name
				},
				channels: result,
				endedChannels: Object.fromEntries(trackedChannels.filter(({ endedAt }) => endedAt !== undefined).map(({ channelId, channelName }) => [channelId, channelName]))
			};
		};

		isMessagePinned = async (channelId: string, messageId: string) => {
			try {
				// Fetch the channel
				const channel = await client.channels.fetch(channelId);
				if (!channel || !channel.isTextBased()) {
					console.log(`Channel ${channelId} is not valid or not text-based.`);
					return false;
				}

				// Fetch the message
				const message = await channel.messages.fetch(messageId);
				// Return the pinned status
				return message.pinned;
			}
			catch {
				return false;
			}
		};

		await checkTrackedMessages(client).catch(error => console.log("Could not check the tracked messages: ", error));
	},
};

interface ChannelData {
	metadata: {
		guildName: string;
	};
	channels: ChannelsByCategory;
	/** The names of the channels in which the last combat ended, by channel ID */
	endedChannels: { [channelId: string]: string };
}
interface ChannelsByCategory {
	[categoryName: string]: {
		[channelId: string]: string; // channel name
	};
}

function transformData(data: any): ChannelsByCategory {
	return data.reduce((result: any, item: any) => {
		const { categoryName, channelId, channelName } = item;

		// Initialize the category if it doesn't exist
		if (!result[categoryName]) {
			result[categoryName] = {};
		}

		// Add channelId and channelName to the category object
		result[categoryName][channelId] = channelName;

		return result;
	}, {});
}

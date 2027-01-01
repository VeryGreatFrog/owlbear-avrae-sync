import type { Guild } from "discord.js";
import type { GuildData } from "../contract.js";
import { PermissionFlagsBits } from "discord.js";
import { buildStartAlias } from "../avrae/startAlias.js";
import { collections } from "../database/database.js";
import { getReadyClient } from "./readyClient.js";
import { getUnreadableChannels } from "./unreadable.js";

/** Whether the bot has no access to a channel, as far as known */
export const isBlocked = (guild: Guild, channelId: string) => {
	const channel = guild.channels.cache.get(channelId);
	const { me } = guild.members;
	// Archived threads are not in the cache, which says nothing about the access to them
	return Boolean(channel && me && !channel.permissionsFor(me).has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory]));
};

/** Get the channels of a server in which there is or was a combat, or nothing when the bot is not in that server */
export const getChannels = async (guildId: string): Promise<GuildData | undefined> => {
	console.info("Getting data for ", guildId);
	const guild = getReadyClient()?.guilds.cache.get(guildId);
	if (!guild)
		return undefined;
	if (!guild.available)
		throw new Error("Discord has an outage in this server");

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
	const blockedChannels = inits.map(({ channelId }) => channelId).filter(id => isBlocked(guild, id));
	return {
		metadata: { guildName: guild.name },
		channels,
		endedChannels,
		blockedChannels,
		unreadableChannels: getUnreadableChannels(guildId),
		startAlias: buildStartAlias(guild.client.user.id)
	};
};

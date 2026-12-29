import { Events } from "discord.js";
import { endInit, updateInit } from "../../database/api.js";
import { activeOnly, collections } from "../../database/database.js";
import { isEnded } from "../../database/initiative.js";
// Not set until the bot is logged in
let readyClient;
/** Get the channels of a server in which there is or was a combat */
export const getChannels = async (guildId) => {
    console.info("Getting data for ", guildId);
    const guild = readyClient?.guilds.cache.get(guildId);
    if (!guild)
        throw new Error(`Guild with ID ${guildId} not found`);
    const inits = await collections.activeInits?.find({ guildId, channelName: { $exists: true, $ne: "" } }, { projection: { _id: 0, channelId: 1, categoryName: 1, channelName: 1, endedAt: 1 } }).toArray() ?? [];
    const channels = {};
    const endedChannels = {};
    for (const { channelId, categoryName, channelName, endedAt } of inits) {
        if (endedAt === undefined)
            (channels[categoryName] ??= {})[channelId] = channelName;
        else
            endedChannels[channelId] = channelName;
    }
    return { metadata: { guildName: guild.name }, channels, endedChannels };
};
/** Catch up with the combats which changed or ended while the bot was offline */
const checkTrackedMessages = async (client) => {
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
    async execute(client) {
        readyClient = client;
        await checkTrackedMessages(client).catch(error => console.error("Could not check the tracked messages: ", error));
    },
};

import { Events } from "discord.js";
import { getIO } from "../../app/socket.js";
import { endInit, insertInit, untrackInit, updateInit } from "../../database/api.js";
import { trackedMessageCache } from "../../database/database.js";
import { isEnded, isInitiative } from "../../database/initiative.js";
import { avraeId } from "../avrae.js";
/** The names of a channel and its category, as the extension shows them */
const getNames = (channel) => channel.isThread()
    ? { channelName: `#${channel.parent?.name} 🡆 #${channel.name}`, categoryName: channel.parent?.parent?.name ?? "" }
    : { channelName: `#${channel.name}`, categoryName: channel.parent?.name ?? "" };
/** Follow a combat from its first pinned message until it ends */
const handleAvraeMessage = async (message) => {
    const { id, content, pinned, channelId, guildId } = message;
    const isTracked = trackedMessageCache.has(id);
    // The combat ended. Avrae marks the initiative message, but skips that when it can not send a DM
    // to whoever ended the combat, or when the message gets too long. It always confirms it in the channel.
    if ((isTracked && isEnded(content)) || content === "Combat ended.") {
        await endInit(channelId, id);
    }
    else if (!isTracked) {
        // A combat started
        if (pinned && isInitiative(content) && !isEnded(content)) {
            const { channelName, categoryName } = getNames(message.channel);
            console.info("Combat started in ", channelName, categoryName);
            await insertInit({ channelId, channelName, categoryName, messageId: id, guildId: guildId ?? "", content });
            getIO().emit("updateGuild", guildId);
        }
    }
    else if (!pinned) {
        // Someone unpinned the message, or it was replaced by a new one
        await untrackInit(id);
        getIO().emit("updateGuild", guildId);
    }
    else if (isInitiative(content)) {
        await updateInit(id, content);
    }
};
export default {
    name: Events.MessageUpdate,
    async execute(_oldMessage, newMessage) {
        try {
            const message = await newMessage.fetch();
            if (message.author.id === avraeId)
                await handleAvraeMessage(message);
        }
        catch (error) {
            console.error("Something went wrong when fetching the message: ", error);
        }
    }
};

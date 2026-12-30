import { Events } from "discord.js";
import { endInit, updateInit } from "../../database/combats.js";
import { trackedMessageCache } from "../../database/database.js";
import { isEnded, isInitiative } from "../../database/initiative.js";
import { avraeId } from "../avrae.js";
import { endedText, getNames, startTracking } from "../catchUp.js";
import { clearUnreadable, looksUnreadable, queueUnreadable } from "../unreadable.js";
/** Follow a combat from its first message which can be read until it ends */
const handleAvraeMessage = async (message) => {
    const { id, content, channelId, channel } = message;
    const isTracked = trackedMessageCache.has(id);
    if (looksUnreadable(message) && !channel.isDMBased())
        queueUnreadable(message, getNames(channel).channelName);
    else
        clearUnreadable(channelId, id);
    // The combat ended. Avrae marks the initiative message, but skips that when it can not send a DM
    // to whoever ended the combat, or when the message gets too long. It always confirms it in the channel.
    if ((isTracked && isEnded(content)) || content === endedText) {
        await endInit(channelId, id);
    }
    else if (isInitiative(content) && !isEnded(content)) {
        // Avrae only edits the message of a running combat, and not the copies from "!init list"
        if (isTracked)
            await updateInit(id, content);
        else
            await startTracking(message);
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

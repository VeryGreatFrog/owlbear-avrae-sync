import { Events } from "discord.js";
import { endInit, updateInit } from "../../database/combats.js";
import { trackedMessageCache } from "../../database/database.js";
import { isEnded, isInitiative } from "../../database/initiative.js";
import { avraeId } from "../avrae.js";
import { endedText, startTracking, stopTracking } from "../catchUp.js";
/** Follow a combat from its first pinned message until it ends */
const handleAvraeMessage = async (message) => {
    const { id, content, pinned, channelId } = message;
    const isTracked = trackedMessageCache.has(id);
    // The combat ended. Avrae marks the initiative message, but skips that when it can not send a DM
    // to whoever ended the combat, or when the message gets too long. It always confirms it in the channel.
    if ((isTracked && isEnded(content)) || content === endedText) {
        await endInit(channelId, id);
    }
    else if (!isTracked) {
        // A combat started
        if (pinned && isInitiative(content) && !isEnded(content))
            await startTracking(message);
    }
    else if (!pinned) {
        // Someone unpinned the message, or it was replaced by a new one
        await stopTracking(message);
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

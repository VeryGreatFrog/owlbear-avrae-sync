import { getIO } from "../../app/socket.js";
import { endInit, insertInit, untrackInit, updateInit } from "../../database/api.js";
import { trackedMessageCache } from "../../database/database.js";
import { isEnded, isInitiative } from "../../database/initiative.js";
import { Events } from "discord.js";
export default {
    name: Events.MessageUpdate,
    execute(oldMessage, newMessage) {
        newMessage.fetch()
            .then(async (fullMessage) => {
            // Avrae message
            if (fullMessage.author.id === "261302296103747584") {
                const ID = fullMessage.id;
                // The combat ended. Avrae marks the initiative message, but skips that when it can not send a DM
                // to whoever ended the combat, or when the message gets too long. It always confirms it in the channel.
                if ((trackedMessageCache.has(ID) && isEnded(fullMessage.content)) || fullMessage.content === "Combat ended.") {
                    await endInit(fullMessage.channelId, ID);
                }
                // Not yet tracking this init post. Combat started.
                else if (!trackedMessageCache.has(ID) && fullMessage.pinned && isInitiative(fullMessage.content) && !isEnded(fullMessage.content)) {
                    const channel = fullMessage.channel;
                    let channelName = `${channel.name}`;
                    let categoryName = "";
                    if (channel.isThread()) {
                        channelName = `#${channel?.parent?.name} 🡆 #${channel.name}`;
                        categoryName = channel?.parent?.parent?.name || "";
                    }
                    else {
                        channelName = `#${channel.name}`;
                        categoryName = channel.parent?.name || "";
                    }
                    console.log("started for ", channelName, categoryName);
                    await insertInit(channel.id, channelName, categoryName, fullMessage?.id, channel.guildId || "", fullMessage?.content);
                    getIO().emit("updateGuild", fullMessage.guildId);
                }
                // We were tracking this message, but it got unpinned by someone, or replaced by a new one.
                else if (trackedMessageCache.has(ID) && !fullMessage.pinned) {
                    await untrackInit(ID);
                    // broadcast that people listening to this guild should refetch.
                    getIO().emit("updateGuild", fullMessage.guildId);
                }
                // We were tracking this message. Update init.
                else if (trackedMessageCache.has(ID) && isInitiative(fullMessage.content)) {
                    await updateInit(ID, fullMessage.content);
                }
            }
        })
            .catch((error) => {
            console.log("Something went wrong when fetching the message: ", error);
        });
    }
};

import { Events } from "discord.js";
import { clearUnreadable } from "../unreadable.js";
export default {
    name: Events.MessageDelete,
    async execute({ channelId, id }) {
        clearUnreadable(channelId, id);
    }
};

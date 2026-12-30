import type { BotEvent } from "../modules.js";
import { Events } from "discord.js";
import { clearUnreadable } from "../unreadable.js";

export default {
	name: Events.MessageDelete,
	async execute({ channelId, id }) {
		clearUnreadable(channelId, id);
	}
} satisfies BotEvent<Events.MessageDelete>;

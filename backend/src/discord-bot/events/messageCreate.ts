import type { BotEvent } from "../modules.js";
import { Events } from "discord.js";
import { learnControllers } from "@/src/database/combats.js";
import { avraeId } from "../avrae.js";

/**
 * Read who controls a combatant. Avrae only says so when it announces a turn:
 * **Initiative 12 (round 1)**: Aria (<@123>)
 * **Next up**: Bram (<@456>)
 * The second one comes right after the code block with the status, on the same line.
 * A group with more than one player is left out, as it does not say who has which combatant.
 */
export const readControllers = (content: string) =>
	[...content.matchAll(/(?:^|```)\*\*(?:Initiative -?\d+ \(round -?\d+\)|Next up)\*\*: (.+) \(<@!?(\d+)>\)$/gm)]
		.map(([, name = "", userId = ""]) => ({ name: name.trim(), userId }));

export default {
	name: Events.MessageCreate,
	async execute(message) {
		// Announcements mention the player. The text itself has to be fetched, as the bot does not receive it.
		if (message.author.id !== avraeId || message.mentions.users.size === 0)
			return;
		try {
			const controllers = readControllers((await message.fetch(true)).content);
			if (controllers.length > 0)
				await learnControllers(message.channelId, controllers);
		}
		catch (error) {
			console.error("Could not read who has the turn: ", error);
		}
	}
} satisfies BotEvent<Events.MessageCreate>;

import type { BotEvent } from "../modules.js";
import { Events } from "discord.js";
import { catchUpAll } from "../catchUp.js";
import { setReadyClient } from "../readyClient.js";

export default {
	name: Events.ClientReady,
	once: true,
	async execute(client) {
		setReadyClient(client);
		await catchUpAll().catch(error => console.error("Could not catch up with the combats: ", error));
	},
} satisfies BotEvent<Events.ClientReady>;

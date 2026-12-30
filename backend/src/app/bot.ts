import type { Client } from "discord.js";
import type { Response } from "express";
import type { BotAnswer } from "../contract.js";
import { buildStartAlias } from "../discord-bot/startAlias.js";
import { app } from "./app.js";

/** Tells the help page which bot this is. Has to be called after the middleware is loaded, as this route needs the rate limit. */
export const initBot = (client: Client) => {
	app.get("/api/bot", (_req, res: Response<BotAnswer>) => {
		// Only known once the bot has logged in
		if (!client.user) {
			res.status(503).json({ error: "discord" });
			return;
		}
		const { id } = client.user;
		res.json({ id, startAlias: buildStartAlias(id) });
	});
};

import type { Response } from "express";
import type { InitiativeAnswer } from "../contract.js";
import { getInitiativeAnswer } from "../database/combats.js";
import { catchUp } from "../discord-bot/catchUp.js";
import { app } from "./app.js";

// How long nobody has to ask for a channel before it counts as opened again
const unwatchedAfterMs = 5 * 60 * 1000;
// How long to hold back the last known state while checking. A check which takes longer sends an update when something changed.
const maxCheckMs = 2000;

// When someone last asked for a channel, by its ID
const lastAsked = new Map<string, number>();

/** Check in Discord what changed in a channel, when nobody asked for it in a while */
const checkWhenReopened = async (channelId: string) => {
	const now = Date.now();
	for (const [id, askedAt] of lastAsked) {
		if (now - askedAt > unwatchedAfterMs)
			lastAsked.delete(id);
	}
	const isWatched = lastAsked.has(channelId);
	lastAsked.set(channelId, now);
	if (!isWatched)
		await Promise.race([catchUp(channelId), new Promise(resolve => setTimeout(resolve, maxCheckMs))]);
};

/** Has to be called after the middleware is loaded, as this route needs the rate limit and the security headers */
export const initInitiative = () => {
	app.get("/api/getInit/:id", async (req, res: Response<InitiativeAnswer>) => {
		const channelId = req.params.id;
		await checkWhenReopened(channelId);
		res.json(await getInitiativeAnswer(channelId));
	});
};

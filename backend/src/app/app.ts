import express from "express";

export const app = express();

app.get("/health/ready", async (_req, res) => {
	res.set("Cache-Control", "no-store");
	try {
		// The database and bot modules load routes that depend on this app during startup.
		const [{ collections }, { default: client }] = await Promise.all([
			import("../database/database.js"),
			import("../discord-bot/client.js"),
		]);
		if (!client.isReady() || !collections.activeInits) {
			res.status(503).end();
			return;
		}
		await collections.activeInits.findOne({}, { projection: { _id: 1 }, maxTimeMS: 1000 });
		res.status(204).end();
	}
	catch {
		res.status(503).end();
	}
});

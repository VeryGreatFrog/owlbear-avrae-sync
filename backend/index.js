import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import dotenv from "dotenv";
import express from "express";
import { app } from "./src/app/app.js";
import { initMapPictures } from "./src/app/mapPictures.js";
import { initSocket } from "./src/app/socket.js";
import { initApi } from "./src/database/api.js";
import { loadMessageCache, startDatabase } from "./src/database/database.js";
import client from "./src/discord-bot/client.js";
import "./src/app/middleware.js";
import "./src/discord-bot/deploy-commands.js";
dotenv.config();
const port = process.env.PORT ?? "3000";
const frontendPath = path.resolve(process.env.frontendPath ?? "../extension");
await startDatabase();
app.set("trust proxy", "loopback");
initApi();
initMapPictures(client);
app.use("/api", (_req, res) => {
    res.status(404).json({ error: "Not found" });
});
// Serve the extension at every other address
app.use("/", express.static(frontendPath));
app.get("/{*splat}", (_req, res) => {
    res.send(fs.readFileSync(path.join(frontendPath, "index.html"), { encoding: "utf-8" }));
});
const httpServer = http.createServer(app);
httpServer.listen(Number.parseInt(port), () => {
    console.info(`API: Server listening to port ${port}`);
});
initSocket(httpServer);
await client.login(process.env.DISCORD_BOT_TOKEN).catch(() => console.error("Failed to connect to discord bot"));
console.info(`Ready! Logged in as ${client.user?.tag}`);
// Has to wait for the bot, as it needs to know which messages to follow
await loadMessageCache();
console.info("\x1B[32m%s\x1B[0m", "APP: Fully initialized.");

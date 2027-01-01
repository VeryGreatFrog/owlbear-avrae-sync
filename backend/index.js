/* eslint-disable perfectionist/sort-imports -- The first one also has to catch what goes wrong while the others load */
import "./src/processErrors.js";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import dotenv from "dotenv";
import express from "express";
import { initAlerts } from "./src/app/admin/alerts.js";
import { initGrowth } from "./src/app/admin/growth.js";
import { initAdmin } from "./src/app/admin/overview.js";
import { app } from "./src/app/app.js";
import { initBot } from "./src/app/bot.js";
import { initInitiative } from "./src/app/initiative.js";
import { initMapPictures } from "./src/app/map/pictures.js";
import { handleError, requireDatabase } from "./src/app/middleware.js";
import { initSocket } from "./src/app/socket.js";
import { watchLog } from "./src/database/admin/problems.js";
import { startDatabase } from "./src/database/database.js";
import client from "./src/discord-bot/client.js";
import { login } from "./src/discord-bot/connection.js";
import "./src/discord-bot/deploy-commands.js";
dotenv.config();
watchLog();
const port = process.env.PORT ?? "3000";
const frontendPath = path.resolve(process.env.frontendPath ?? "../extension");
app.set("trust proxy", "loopback");
// These do not need the database
initBot(client);
initAdmin();
app.use("/api", requireDatabase);
initInitiative();
initMapPictures(client);
app.use("/api", (_req, res) => {
    res.status(404).json({ error: "Not found" });
});
// Serve the extension at every other address
app.use("/", express.static(frontendPath));
app.get("/{*splat}", (_req, res) => {
    res.send(fs.readFileSync(path.join(frontendPath, "index.html"), { encoding: "utf-8" }));
});
// Only catches the errors of what was added before it
app.use(handleError);
const httpServer = http.createServer(app);
httpServer.on("error", (error) => {
    console.error(`API: Could not listen to port ${port}. Another program, or another copy of the backend, may be using it. `, error);
    process.exit(1);
});
httpServer.listen(Number.parseInt(port), () => {
    console.info(`API: Server listening to port ${port}`);
});
initSocket(httpServer);
initAlerts();
initGrowth(client);
// The server is up before these are, so that the extension can tell what it is waiting for
await startDatabase();
await login();

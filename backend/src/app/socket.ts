import type { Server as HttpServer } from "node:http";
import type { ClientToServerEvents, ServerToClientEvents } from "../contract.js";
import { Server } from "socket.io";
import { getChannels } from "../discord-bot/channels.js";
import { trackReports } from "./admin/reports.js";
import { trackMapTab } from "./map/tabs.js";
import { getOutage, onStatusChange } from "./status.js";

type AppServer = Server<ClientToServerEvents, ServerToClientEvents>;

let io: AppServer | undefined;

export const initSocket = (httpServer: HttpServer) => {
	const server: AppServer = new Server(httpServer);
	io = server;
	// Tell the extension what is not working, and when it works again
	onStatusChange(outage => server.emit("status", outage ?? "ok"));
	server.on("connection", (socket) => {
		console.info("Socket connected");
		socket.emit("status", getOutage() ?? "ok");
		trackMapTab(socket);
		trackReports(socket);

		socket.on("getChannels", async (guildId: unknown, callback) => {
			if (typeof guildId !== "string" || typeof callback !== "function")
				return;
			// Before the bot is connected, every server looks like one it is not in
			const outage = getOutage();
			if (outage !== undefined) {
				callback({ status: "error", reason: outage });
				return;
			}
			try {
				const data = await getChannels(guildId);
				callback(data ? { status: "ok", data } : { status: "error", reason: "unknownServer" });
			}
			catch (error) {
				console.error(`Could not get the channels of server ${guildId}: `, error);
				callback({ status: "error", reason: "unknown" });
			}
		});
	});
};

export const getIO = () => {
	if (!io)
		throw new Error("Socket.IO not initialized");
	return io;
};

export const broadcastInit = (channelId: string) => {
	getIO().emit("initUpdate", channelId);
};

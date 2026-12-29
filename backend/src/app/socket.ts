import type { Server as HttpServer } from "node:http";
import { Server } from "socket.io";
import { getChannels } from "../discord-bot/events/ready.js";
import { trackMapTab } from "./mapTabs.js";

let io: Server | undefined;

export const initSocket = (server: HttpServer) => {
	io = new Server(server);
	io.on("connection", (socket) => {
		console.info("Socket connected");
		trackMapTab(socket);

		socket.on("getChannels", async (guildId, callback) => {
			try {
				callback({ status: "ok", data: await getChannels(guildId) });
			}
			catch (error) {
				callback({ status: "error", error });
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
	getIO().volatile.emit("initUpdate", channelId);
};

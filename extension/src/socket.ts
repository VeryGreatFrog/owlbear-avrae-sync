import { io } from "socket.io-client";
import room from "./managers/ChannelConnection";
import tokenManager from "./managers/TokenManager";

export const socket = io(import.meta.env.DEV ? "http://localhost:3000" : "", { transports: ["websocket", "polling"] });

// Catch up with what was missed while the connection was gone
socket.on("connect", () => {
	if (room.channelId !== "")
		tokenManager.syncTokens();
});

socket.on("initUpdate", (channelId) => {
	if (channelId === room.channelId)
		tokenManager.receiveUpdate();
});

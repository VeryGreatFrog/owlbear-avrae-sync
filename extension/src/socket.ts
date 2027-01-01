import type { Socket } from "socket.io-client";
import type { ClientToServerEvents, Dependency, ServerToClientEvents } from "./types";
import { io } from "socket.io-client";
import { reactive, watch } from "vue";
import tokenManager from "./managers/combat/TokenManager";
import room from "./managers/room/RoomSettings";

export const socket: Socket<ServerToClientEvents, ClientToServerEvents> = io(import.meta.env.DEV ? "http://localhost:3000" : "", { transports: ["websocket", "polling"] });

interface ServerStatus {
	/** Whether the server can be reached at all */
	isOnline: boolean;
	/** What the server itself can't reach, if anything, see backend/src/app/status.ts */
	outage: "" | Dependency;
	/** Whether updates from Discord can arrive now */
	readonly isWorking: boolean;
}

export const server = reactive<ServerStatus>({
	isOnline: true,
	outage: "",
	get isWorking() {
		return this.isOnline && this.outage === "";
	}
});

socket.on("connect", () => {
	server.isOnline = true;
});
const onOffline = () => {
	server.isOnline = false;
};
socket.on("disconnect", onOffline);
socket.on("connect_error", onOffline);
// The server sends this at every connection and every change
socket.on("status", (status) => {
	server.outage = status === "ok" ? "" : status;
});

// Catch up with what was missed during an interruption
watch(() => server.isWorking, (isWorking) => {
	if (isWorking && room.channelId !== "")
		tokenManager.syncTokens();
});

socket.on("initUpdate", (channelId) => {
	if (channelId === room.channelId)
		tokenManager.receiveUpdate();
});

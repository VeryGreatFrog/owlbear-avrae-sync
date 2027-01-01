/* Tells the server which room this is, what is used in it and what went wrong, for the admin page */
import type { Feature } from "../../types";
import OBR from "@owlbear-rodeo/sdk";
import { watch } from "vue";
import { server, socket } from "../../socket";
import { onFailure } from "./Failures";
import room from "./RoomSettings";
import { onUse } from "./Uses";

// The server only counts rooms, so it does not have to know about every time
const useIntervalMs = 12 * 60 * 60 * 1000;

const describe = (error: unknown) => error instanceof Error ? error.stack ?? error.message : String(error);

/** Send everything that fails from now on */
export const initFailureReports = () => {
	onFailure((message, error) => socket.emit("reportProblem", { message, detail: describe(error) }));
};

/** Send which features are used in this room from now on */
const initUseReports = () => {
	const sentAt = new Map<Feature, number>();
	onUse((feature) => {
		if (!server.isWorking || Date.now() - (sentAt.get(feature) ?? 0) < useIntervalMs)
			return;
		sentAt.set(feature, Date.now());
		socket.emit("reportUse", feature);
	});
};

/** Let the server count this room, also after a new connection or when it is connected to something else */
export const initRoomReport = () => {
	watch(() => [server.isWorking, room.guildId, room.channelId], () => {
		if (server.isWorking)
			socket.emit("reportRoom", { roomId: OBR.room.id, guildId: room.guildId, channelId: room.channelId });
	}, { immediate: true });
	initUseReports();
};

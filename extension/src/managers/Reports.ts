/* Tells the server which room this is and what went wrong in it, for the admin page */
import OBR from "@owlbear-rodeo/sdk";
import { watch } from "vue";
import { server, socket } from "../socket";
import room from "./ChannelConnection";
import { onFailure } from "./Failures";

const describe = (error: unknown) => error instanceof Error ? error.stack ?? error.message : String(error);

/** Send everything that fails from now on */
export const initFailureReports = () => {
	onFailure((message, error) => socket.emit("reportProblem", { message, detail: describe(error) }));
};

/** Let the server count this room, also after a new connection or when it is connected to something else */
export const initRoomReport = () => {
	watch(() => [server.isWorking, room.guildId, room.channelId], () => {
		if (server.isWorking)
			socket.emit("reportRoom", { roomId: OBR.room.id, guildId: room.guildId, channelId: room.channelId });
	}, { immediate: true });
};

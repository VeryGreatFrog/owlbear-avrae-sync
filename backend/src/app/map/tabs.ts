import type { Socket } from "socket.io";
import type { ClientToServerEvents, MapMode, ServerToClientEvents } from "../../contract.js";
import { collections } from "../../database/database.js";
import { isLinked, saveTab } from "../../database/mapLinks.js";
import { createQueue, isRecord } from "../../helper.js";

/** The connection with one open Owlbear tab */
export type Tab = Socket<ClientToServerEvents, ServerToClientEvents>;

const isMapMode = (value: unknown): value is MapMode => value === "automatic" || value === "request" || value === "off";

// The open Owlbear tabs which can draw the map, by channel ID. The one which was opened last comes last.
const tabs = new Map<string, Set<Tab>>();

export const getTabs = (channelId: string) => [...tabs.get(channelId) ?? []].reverse();

const removeTab = (socket: Tab) => {
	for (const [channelId, sockets] of tabs) {
		sockets.delete(socket);
		if (sockets.size === 0)
			tabs.delete(channelId);
	}
};

/** Let a tab tell for which channel it can draw the map. Without a valid token it is not counted. */
export const trackMapTab = (socket: Tab) => {
	// Checking a token takes a moment, so handle the messages of a tab one at a time
	const queue = createQueue();

	const handle = async (data: unknown, answer: unknown) => {
		removeTab(socket);
		const { channelId, token, mode, roomUrl } = isRecord(data) ? data : {};
		// Without a database, nothing can be said about the link
		if (typeof channelId !== "string" || typeof token !== "string" || token === "" || !isMapMode(mode) || !collections.mapLinks)
			return;
		if (!await isLinked(channelId, token)) {
			if (typeof answer === "function")
				answer("unlinked");
			return;
		}
		await saveTab(channelId, token, mode, roomUrl);
		if (mode !== "off" && socket.connected)
			tabs.set(channelId, (tabs.get(channelId) ?? new Set()).add(socket));
	};

	socket.on("mapSharing", (data: unknown, answer: unknown) => {
		queue(async () => handle(data, answer)).catch(error => console.error("Could not register a map tab: ", error));
	});
	socket.on("disconnect", () => removeTab(socket));
};

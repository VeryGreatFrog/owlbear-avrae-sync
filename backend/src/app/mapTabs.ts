import type { Socket } from "socket.io";
import { collections } from "../database/database.js";
import { isLinked, saveTab } from "../database/mapLinks.js";

/** When the map is posted: at every turn and move, only when someone asks for it, or not at all */
export type MapMode = "automatic" | "request" | "off";
const modes: unknown[] = ["automatic", "request", "off"] satisfies MapMode[];

// The open Owlbear tabs which can draw the map, by channel ID. The one which was opened last comes last.
const tabs = new Map<string, Set<Socket>>();

export const getTabs = (channelId: string) => [...tabs.get(channelId) ?? []].reverse();

const removeTab = (socket: Socket) => {
	for (const [channelId, sockets] of tabs) {
		sockets.delete(socket);
		if (sockets.size === 0)
			tabs.delete(channelId);
	}
};

/** Let a tab tell for which channel it can draw the map. Without a valid token it is not counted. */
export const trackMapTab = (socket: Socket) => {
	// Checking a token takes a moment, so handle the messages of a tab one at a time
	let queue = Promise.resolve();

	const handle = async (data: any, answer: unknown) => {
		removeTab(socket);
		const { channelId, token, mode, roomUrl } = data ?? {};
		// Without a database, nothing can be said about the link
		if (typeof channelId !== "string" || typeof token !== "string" || token === "" || !modes.includes(mode) || !collections.mapLinks)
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

	socket.on("mapSharing", (data, answer) => {
		queue = queue.then(async () => handle(data, answer)).catch(error => console.error("Could not register a map tab: ", error));
	});
	socket.on("disconnect", () => removeTab(socket));
};

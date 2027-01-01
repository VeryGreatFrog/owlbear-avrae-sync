import { collections } from "../../database/database.js";
import { isLinked, saveTab } from "../../database/mapLinks.js";
import { createQueue, isRecord } from "../../helper.js";
const isMapMode = (value) => value === "automatic" || value === "request" || value === "off";
// The open Owlbear tabs which can draw the map, by channel ID. The one which was opened last comes last.
const tabs = new Map();
export const getTabs = (channelId) => [...tabs.get(channelId) ?? []].reverse();
const removeTab = (socket) => {
    for (const [channelId, sockets] of tabs) {
        sockets.delete(socket);
        if (sockets.size === 0)
            tabs.delete(channelId);
    }
};
/** Let a tab tell for which channel it can draw the map. Without a valid token it is not counted. */
export const trackMapTab = (socket) => {
    // Checking a token takes a moment, so handle the messages of a tab one at a time
    const queue = createQueue();
    const handle = async (data, answer) => {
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
    socket.on("mapSharing", (data, answer) => {
        queue(async () => handle(data, answer)).catch(error => console.error("Could not register a map tab: ", error));
    });
    socket.on("disconnect", () => removeTab(socket));
};

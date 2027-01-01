import { Server } from "socket.io";
import { getChannels } from "../discord-bot/channels.js";
import { trackReports } from "./admin/reports.js";
import { trackMapTab } from "./map/tabs.js";
import { getOutage, onStatusChange } from "./status.js";
let io;
export const initSocket = (httpServer) => {
    const server = new Server(httpServer);
    io = server;
    // Tell the extension what is not working, and when it works again
    onStatusChange(outage => server.emit("status", outage ?? "ok"));
    server.on("connection", (socket) => {
        console.info("Socket connected");
        socket.emit("status", getOutage() ?? "ok");
        trackMapTab(socket);
        trackReports(socket);
        socket.on("getChannels", async (guildId, callback) => {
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
export const broadcastInit = (channelId) => {
    getIO().emit("initUpdate", channelId);
};

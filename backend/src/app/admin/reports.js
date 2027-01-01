import { addProblem } from "../../database/admin/problems.js";
import { isFeature, saveRoom, saveUse, touchRooms } from "../../database/admin/rooms.js";
import { createQueue, hash, isRecord } from "../../helper.js";
// Only the last time counts, so there is no need to save it more often
const useIntervalMs = 60 * 60 * 1000;
const maxProblemsPerTab = 10;
// For all tabs together, so that nobody can fill the database
const maxProblemsPerHour = 200;
// The room of every open tab, by the ID of its connection
const openRooms = new Map();
let problemsThisHour = 0;
setInterval(() => problemsThisHour = 0, 60 * 60 * 1000).unref();
/** The hashes of the rooms which are open in at least one tab */
export const getOpenRooms = () => [...new Set(openRooms.values())];
const isDiscordId = (value) => typeof value === "string" && /^(?:\d{17,20})?$/.test(value);
export const trackReports = (socket) => {
    const queue = createQueue();
    let lastReport = "";
    let problems = 0;
    const usedAt = new Map();
    socket.on("reportRoom", (data) => {
        const { roomId, guildId, channelId } = isRecord(data) ? data : {};
        if (typeof roomId !== "string" || !/^[\w-]{1,64}$/.test(roomId) || !isDiscordId(guildId) || !isDiscordId(channelId))
            return;
        const roomHash = hash(roomId);
        const report = [roomHash, guildId, channelId].join(" ");
        // A tab stays in the same room
        if (report === lastReport || (openRooms.get(socket.id) ?? roomHash) !== roomHash)
            return;
        lastReport = report;
        openRooms.set(socket.id, roomHash);
        queue(async () => saveRoom(roomHash, guildId, channelId)).catch((error) => {
            lastReport = "";
            console.error("Could not count a room: ", error);
        });
    });
    socket.on("reportUse", (feature) => {
        const roomHash = openRooms.get(socket.id);
        if (!isFeature(feature) || roomHash === undefined || Date.now() - (usedAt.get(feature) ?? 0) < useIntervalMs)
            return;
        usedAt.set(feature, Date.now());
        queue(async () => saveUse(roomHash, feature)).catch(error => console.error("Could not count the use of a feature: ", error));
    });
    socket.on("reportProblem", (data) => {
        const { message, detail } = isRecord(data) ? data : {};
        if (typeof message !== "string" || typeof detail !== "string" || problems >= maxProblemsPerTab || problemsThisHour >= maxProblemsPerHour)
            return;
        problems++;
        problemsThisHour++;
        addProblem("extension", message, detail);
    });
    socket.on("disconnect", () => {
        const roomHash = openRooms.get(socket.id);
        openRooms.delete(socket.id);
        if (roomHash !== undefined)
            touchRooms([roomHash]).catch(error => console.error("Could not count a room: ", error));
    });
};

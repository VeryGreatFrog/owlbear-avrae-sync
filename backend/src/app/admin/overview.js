import { getDays, getServerChanges } from "../../database/admin/growth.js";
import { getProblems, removeProblem } from "../../database/admin/problems.js";
import { countRooms, countRoomsByGuild, countUses } from "../../database/admin/rooms.js";
import { activeOnly, collections } from "../../database/database.js";
import { isBlocked } from "../../discord-bot/channels.js";
import { getReadyClient } from "../../discord-bot/readyClient.js";
import { getUnreadableChannels } from "../../discord-bot/unreadable.js";
import { app } from "../app.js";
import { getOutages } from "../status.js";
import { sendToOwner } from "./alerts.js";
import { saveGrowth } from "./growth.js";
import { getOpenRooms } from "./reports.js";
import { initAdminSession, requireAdmin } from "./session.js";
const startedAt = Date.now();
/** What is in the database, or nothing when it can't be reached */
const readDatabase = async () => {
    if (!collections.rooms || getOutages().includes("database"))
        return undefined;
    try {
        // Also brings the open rooms up to date
        await saveGrowth();
        const [rooms, features, days, serverChanges, roomsByGuild, combats] = await Promise.all([
            countRooms(),
            countUses(),
            getDays(),
            getServerChanges(),
            countRoomsByGuild(),
            collections.activeInits?.find(activeOnly, { projection: { _id: 0, guildId: 1, channelId: 1, channelName: 1 } }).toArray()
        ]);
        return { rooms, features, days, serverChanges, roomsByGuild, combats: combats ?? [] };
    }
    catch (error) {
        console.error("Could not read the database for the admin page: ", error);
        return undefined;
    }
};
/** The servers with the bot, or nothing until it has logged in */
const getServers = (saved) => getReadyClient()?.guilds.cache.map((guild) => {
    const { id, name, memberCount, joinedTimestamp, available } = guild;
    const combats = saved?.combats.filter(({ guildId }) => guildId === id);
    return {
        id,
        // Discord does not send these during an outage in the server
        name: name ?? "",
        members: memberCount ?? 0,
        joinedAt: joinedTimestamp ?? 0,
        isAvailable: available,
        rooms: saved && (saved.roomsByGuild.get(id) ?? 0),
        combats: combats?.length,
        blockedChannels: available ? combats?.filter(({ channelId }) => isBlocked(guild, channelId)).map(({ channelName }) => channelName) ?? [] : [],
        unreadableChannels: Object.values(getUnreadableChannels(id))
    };
});
const getOverview = async () => {
    const [saved, problems] = await Promise.all([readDatabase(), getProblems()]);
    return {
        startedAt,
        outages: getOutages(),
        servers: getServers(saved),
        rooms: saved && { openNow: getOpenRooms().length, ...saved.rooms },
        features: saved?.features,
        days: saved?.days ?? [],
        serverChanges: saved?.serverChanges ?? [],
        problems
    };
};
/** Has to be called after the middleware is loaded, but before the database is required, as this page also shows an outage */
export const initAdmin = () => {
    initAdminSession();
    app.get("/api/admin/overview", requireAdmin, async (_req, res) => {
        res.json(await getOverview());
    });
    app.post("/api/admin/message", requireAdmin, async (_req, res) => {
        try {
            await sendToOwner("👋 This is a test from the admin page of Initiative Leap. New problems and long outages will show up here.");
            res.status(204).end();
        }
        catch (error) {
            console.error("Could not send a direct message to the owner of the bot: ", error);
            res.status(502).json({ error: "discord" });
        }
    });
    app.delete("/api/admin/problems/:key", requireAdmin, async (req, res) => {
        await removeProblem(String(req.params.key));
        res.status(204).end();
    });
};

/* The data of the admin page, extension/admin.html */
import type { Response } from "express";
import type { AdminOverview, AdminServer } from "../contract.js";
import { activeOnly, collections } from "../database/database.js";
import { getProblems, removeProblem } from "../database/problems.js";
import { countRooms, countRoomsByGuild, touchRooms } from "../database/rooms.js";
import { isBlocked } from "../discord-bot/channels.js";
import { getReadyClient } from "../discord-bot/readyClient.js";
import { getUnreadableChannels } from "../discord-bot/unreadable.js";
import { initAdminSession, requireAdmin } from "./adminSession.js";
import { app } from "./app.js";
import { getOpenRooms } from "./reports.js";
import { getOutages } from "./status.js";

const startedAt = Date.now();

/** What is in the database, or nothing when it can't be reached */
const readDatabase = async () => {
	if (!collections.rooms || getOutages().includes("database"))
		return undefined;
	try {
		// Rooms which stay open for days are only saved when they are opened and closed
		await touchRooms(getOpenRooms());
		const [rooms, roomsByGuild, combats] = await Promise.all([
			countRooms(),
			countRoomsByGuild(),
			collections.activeInits?.find(activeOnly, { projection: { _id: 0, guildId: 1, channelId: 1, channelName: 1 } }).toArray()
		]);
		return { rooms, roomsByGuild, combats: combats ?? [] };
	}
	catch (error) {
		console.error("Could not read the database for the admin page: ", error);
		return undefined;
	}
};

type Saved = Awaited<ReturnType<typeof readDatabase>>;

/** The servers with the bot, or nothing until it has logged in */
const getServers = (saved: Saved): AdminServer[] | undefined =>
	getReadyClient()?.guilds.cache.map((guild) => {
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

const getOverview = async (): Promise<AdminOverview> => {
	const [saved, problems] = await Promise.all([readDatabase(), getProblems()]);
	return {
		startedAt,
		outages: getOutages(),
		servers: getServers(saved),
		rooms: saved && { openNow: getOpenRooms().length, ...saved.rooms },
		problems
	};
};

/** Has to be called after the middleware is loaded, but before the database is required, as this page also shows an outage */
export const initAdmin = () => {
	initAdminSession();

	app.get("/api/admin/overview", requireAdmin, async (_req, res: Response<AdminOverview>) => {
		res.json(await getOverview());
	});

	app.delete("/api/admin/problems/:key", requireAdmin, async (req, res) => {
		await removeProblem(String(req.params.key));
		res.status(204).end();
	});
};

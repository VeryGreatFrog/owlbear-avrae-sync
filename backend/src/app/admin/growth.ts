/* Keeps the history for the admin page up to date, see database/admin/growth.ts */
import type { Client } from "discord.js";
import { Events } from "discord.js";
import { saveDay, saveServers } from "../../database/admin/growth.js";
import { touchRooms } from "../../database/admin/rooms.js";
import { getReadyClient } from "../../discord-bot/readyClient.js";
import { createQueue } from "../../helper.js";
import { getOutages, onStatusChange } from "../status.js";
import { getOpenRooms } from "./reports.js";

const intervalMs = 10 * 60_000;

// Two at the same time would both add a new server
const queue = createQueue();

/** Save how many servers and rooms there are now. Never fails, as the next time does the same. */
export const saveGrowth = async () => queue(async () => {
	if (getOutages().includes("database"))
		return;
	const guilds = getReadyClient()?.guilds.cache;
	// Rooms which stay open for days are only saved when they are opened and closed
	await touchRooms(getOpenRooms());
	await saveDay(guilds?.size);
	if (guilds)
		await saveServers([...guilds.values()]);
}).catch(error => console.error("Could not save the numbers of today: ", error));

export const initGrowth = (client: Client) => {
	setInterval(() => void saveGrowth(), intervalMs);
	onStatusChange(() => void saveGrowth());
	client.on(Events.GuildCreate, () => void saveGrowth());
	client.on(Events.GuildDelete, () => void saveGrowth());
};

import { DiscordjsError, DiscordjsErrorCodes, Events } from "discord.js";
import { getIO } from "../app/socket.js";
import { getOutage, onStatusChange, setWorking } from "../app/status.js";
import { catchUpAll } from "./catchUp.js";
import client from "./client.js";
const firstRetryMs = 10_000;
// Discord limits how often a bot can log in per day
const maxRetryMs = 5 * 60_000;
// Being ready for the first time already catches up, see events/ready.ts
let wasReady = false;
/** Find out what changed during an interruption, as Discord does not always repeat what was missed */
const recover = () => {
    if (wasReady && getOutage() === undefined)
        catchUpAll().catch(error => console.error("Could not catch up with the combats: ", error));
};
onStatusChange(recover);
client.once(Events.ClientReady, ({ user }) => {
    console.info(`Ready! Logged in as ${user.tag}`);
    setWorking("discord", true);
    wasReady = true;
});
// Discord started over instead of sending what was missed, which can also happen after a short interruption
client.on(Events.ShardReady, () => {
    if (!wasReady)
        return;
    setWorking("discord", true);
    recover();
});
client.on(Events.ShardResume, () => setWorking("discord", true));
client.on(Events.ShardReconnecting, () => setWorking("discord", false));
client.on(Events.ShardDisconnect, ({ code }) => {
    console.error(`Discord closed the connection for good (code ${code}). Check the bot in the Discord developer portal, and restart.`);
    setWorking("discord", false);
});
client.on(Events.ShardError, error => console.error("Lost the connection to Discord: ", error.message));
// Let the extension look again when the bot is added to a server, removed from it, or when the server had an outage
const updateGuild = ({ id }) => {
    getIO().emit("updateGuild", id);
};
client.on(Events.GuildCreate, updateGuild);
client.on(Events.GuildDelete, updateGuild);
client.on(Events.GuildAvailable, updateGuild);
client.on(Events.GuildUnavailable, updateGuild);
/** Log the bot in, and keep trying while Discord can't be reached */
export const login = async (retryMs = firstRetryMs) => {
    try {
        await client.login(process.env.DISCORD_BOT_TOKEN ?? "");
    }
    catch (error) {
        if (error instanceof DiscordjsError && error.code === DiscordjsErrorCodes.TokenInvalid) {
            console.error("Discord does not accept the bot token. Check DISCORD_BOT_TOKEN in backend/.env, and restart.");
            return;
        }
        console.error(`Could not connect to Discord, trying again in ${retryMs / 1000} seconds: `, error);
        setTimeout(() => void login(Math.min(retryMs * 2, maxRetryMs)), retryMs);
    }
};

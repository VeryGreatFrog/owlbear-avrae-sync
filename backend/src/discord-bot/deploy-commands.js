import { DiscordAPIError, Events, RESTJSONErrorCodes } from "discord.js";
import client from "./client.js";
const retryDelayMs = 10_000;
const maxAttempts = 5;
/** Remove the commands which an older version registered for one server only, as they would be listed twice there */
const removeDuplicates = async (guild, names) => {
    try {
        const commands = await guild.commands.fetch();
        for (const command of commands.filter(({ name }) => names.has(name)).values())
            await command.delete();
    }
    catch (error) {
        if (error instanceof DiscordAPIError && error.code === RESTJSONErrorCodes.MissingAccess)
            console.warn(`Slash commands are not allowed in the server ${guild.name}. Add the bot there again with the invite link.`);
        else
            console.error(`Could not check the slash commands in the server ${guild.name}: `, error);
    }
};
/** Register the commands for every server, also those which the bot is added to later */
const deployCommands = async (attempt = 1) => {
    try {
        // This replaces all commands of the bot which is logged in, so it does not depend on an ID in the settings
        const commands = await client.application.commands.set(client.commands.map(({ data }) => data.toJSON()));
        console.info(`Registered ${commands.size} slash commands for all servers. The bot is in ${client.guilds.cache.size} now.`);
    }
    catch (error) {
        console.error(`Could not register the slash commands (attempt ${attempt} of ${maxAttempts}): `, error);
        if (attempt < maxAttempts)
            setTimeout(() => void deployCommands(attempt + 1), retryDelayMs);
        return;
    }
    const names = new Set(client.commands.keys());
    for (const guild of client.guilds.cache.values())
        await removeDuplicates(guild, names);
};
client.once(Events.ClientReady, () => void deployCommands());

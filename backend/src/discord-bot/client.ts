import fs from "node:fs";
import { Client, Collection, GatewayIntentBits, IntentsBitField, Partials } from "discord.js";

export interface ClientWithCommands extends Client {
	commands: Collection<string, any>;
}

const client = new Client({ partials: [Partials.Message], intents: [GatewayIntentBits.Guilds, IntentsBitField.Flags.GuildMessages] }) as ClientWithCommands;
export default client;

/** Load what every file in a folder next to this one exports */
const loadModules = async (folder: string) => {
	const folderUrl = new URL(`./${folder}/`, import.meta.url);
	const files = fs.readdirSync(folderUrl).filter(file => file.endsWith(".ts") || file.endsWith(".js"));
	const modules = [];
	for (const file of files) {
		const { default: loaded } = await import(new URL(file, folderUrl).href);
		modules.push(loaded);
	}
	return modules;
};

const events = await loadModules("events");
for (const event of events)
	client[event.once === true ? "once" : "on"](event.name, (...args) => event.execute(...args));
console.info(`Loaded ${events.length} discord events!`);

const commands = await loadModules("commands");
client.commands = new Collection(commands.map(command => [command.data.name, command]));
console.info(`Loaded ${commands.length} discord commands!`);

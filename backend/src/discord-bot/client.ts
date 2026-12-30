import fs from "node:fs";
import { Client, Collection, GatewayIntentBits, IntentsBitField, Partials } from "discord.js";
import { isRecord } from "../helper.js";
import { isBotEvent, isCommand } from "./modules.js";

const client = new Client({ partials: [Partials.Message], intents: [GatewayIntentBits.Guilds, IntentsBitField.Flags.GuildMessages] });
export default client;

/** Load what every file in a folder next to this one exports */
const loadModules = async <T>(folder: string, isValid: (value: unknown) => value is T) => {
	const folderUrl = new URL(`./${folder}/`, import.meta.url);
	const files = fs.readdirSync(folderUrl).filter(file => file.endsWith(".ts") || file.endsWith(".js"));
	const modules: T[] = [];
	for (const file of files) {
		const loaded: unknown = await import(new URL(file, folderUrl).href);
		if (!isRecord(loaded) || !isValid(loaded.default))
			throw new Error(`The default export of ${folder}/${file} is not what it should be, see modules.ts`);
		modules.push(loaded.default);
	}
	return modules;
};

const events = await loadModules("events", isBotEvent);
for (const event of events)
	client[event.once === true ? "once" : "on"](event.name, async (...args) => event.execute(...args));
console.info(`Loaded ${events.length} discord events!`);

const commands = await loadModules("commands", isCommand);
client.commands = new Collection(commands.map(command => [command.data.name, command]));
console.info(`Loaded ${commands.length} discord commands!`);

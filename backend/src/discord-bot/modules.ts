/* What the files in the commands and events folders have to export, which client.ts loads */
import type { AutocompleteInteraction, ChatInputCommandInteraction, ClientEvents, Collection, RESTPostAPIChatInputApplicationCommandsJSONBody } from "discord.js";
import { isRecord } from "../helper.js";

export interface Command {
	data: {
		readonly name: string;
		toJSON: () => RESTPostAPIChatInputApplicationCommandsJSONBody;
	};
	execute: (interaction: ChatInputCommandInteraction) => Promise<void>;
	autocomplete?: (interaction: AutocompleteInteraction) => Promise<void>;
}

export interface BotEvent<Name extends keyof ClientEvents = keyof ClientEvents> {
	name: Name;
	/** Only run this the first time */
	once?: boolean;
	execute: (...args: ClientEvents[Name]) => Promise<void>;
}

declare module "discord.js" {
	// Adds this to the client of discord.js, so that every interaction and event has it too
	interface Client {
		commands: Collection<string, Command>;
	}
}

export const isCommand = (value: unknown): value is Command =>
	isRecord(value) && isRecord(value.data) && typeof value.data.name === "string" && typeof value.execute === "function";

export const isBotEvent = (value: unknown): value is BotEvent =>
	isRecord(value) && typeof value.name === "string" && typeof value.execute === "function";

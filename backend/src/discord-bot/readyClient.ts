/*
 * The client once it is logged in. What the events and commands use can't import client.ts for this,
 * as that file waits until those are loaded.
 */
import type { Client } from "discord.js";

let readyClient: Client<true> | undefined;
let resolveReady: () => void;

/** Resolves once the bot is logged in */
export const ready = new Promise<void>((resolve) => {
	resolveReady = resolve;
});

/** The client, or nothing until the bot is logged in */
export const getReadyClient = () => readyClient;

export const setReadyClient = (client: Client<true>) => {
	readyClient = client;
	resolveReady();
};

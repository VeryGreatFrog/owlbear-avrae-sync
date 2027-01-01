/* Puts the servers with the bot in order for the admin page, with what is wrong in each of them */
import type { AdminServer } from "../types";

export interface ListedServer extends AdminServer {
	/** What is wrong in it now, in words */
	problems: string[];
}

const describeServer = ({ isAvailable, blockedChannels, unreadableChannels }: AdminServer) => [
	...isAvailable ? [] : ["Discord has an outage in this server."],
	...blockedChannels.map(name => `The bot has no access to ${name}, which has a combat.`),
	...unreadableChannels.map(name => `The combat in ${name} was started without !start, so the bot can't read it.`)
];

/** The servers with a problem first, then the ones with the most rooms */
export const listServers = (servers: AdminServer[]): ListedServer[] => servers
	.map(server => ({ ...server, problems: describeServer(server) }))
	.sort((a, b) => b.problems.length - a.problems.length || (b.rooms ?? 0) - (a.rooms ?? 0) || a.name.localeCompare(b.name));

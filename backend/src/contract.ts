/*
 * What the backend and the extension send each other. The extension imports these types from here, so a change
 * which only one of the two follows shows up in the type check. Keep this file free of imports and of code that runs.
 */

/** What the backend needs to follow combats */
export type Dependency = "database" | "discord";

export interface CombatantData {
	name: string;
	/** The members of a group have that of the group */
	initiative?: number;
	/** Instead of the numbers, for combatants whose health is private */
	hpStatus?: string;
	hp?: number;
	maxHp?: number;
	thp?: number;
	/** The extension only gets this for who is most likely a player character */
	ac?: number;
	/** Whether this is most likely a player character, as Avrae does not say so */
	isPlayer?: boolean;
	conditions?: string;
	isCurrentTurn?: boolean;

	/** Part of a group which Avrae shows as one line, so everything but the turn is the last known state */
	isHidden?: boolean;
	/** The name of the group it is in */
	group?: string;
	/** Only set for a group which Avrae shows as one line: how many combatants are in it */
	groupSize?: number;
}

/** What Avrae left out of its message, because it was too long */
export interface Shortened {
	/** The AC, effects and notes of everyone are left out */
	notesHidden: boolean;
	/** The message is almost too long for Avrae to update it at all */
	nearlyFull: boolean;
	/** The groups which are shown as one line, and how many of their members were seen before that */
	groups: { name: string; size: number; known: number }[];
}

export interface Initiative {
	/** Zero until the first turn */
	round: number;
	/** By name */
	combatants: Record<string, CombatantData>;
	shortened: Shortened;
}

interface CombatHistory {
	/** Which combat this is, or was. It stays the same when Avrae moves the combat to a new message. */
	combatId: string;
	/** Everyone who died in the combat, also after they were removed from it */
	dead: string[];
}

/** The answer of /api/getInit: a combat, one which ended, or that there is none */
export type InitiativeAnswer =
	| Initiative & CombatHistory
	| { ended: true } & CombatHistory
	| { error: string };

/** The channels of a Discord server in which there is or was a combat */
export interface GuildData {
	metadata: {
		guildName: string;
	};
	/** The names of the channels with a combat, by category name and channel ID */
	channels: Record<string, Record<string, string>>;
	/** The names of the channels in which the last combat ended, by channel ID */
	endedChannels: Record<string, string>;
	/** The IDs of those channels which the bot has no access to, so it does not notice what happens there */
	blockedChannels: string[];
	/** The names of the channels with a combat which the bot can't read, as it was started without the alias, by channel ID */
	unreadableChannels: Record<string, string>;
	/** The command for Avrae which adds "!start". It is the only way to start a combat which the bot can read. */
	startAlias: string;
}

/** The answer of /api/bot, for the help page: the Discord ID of the bot, and the command for Avrae which adds "!start" */
export type BotAnswer =
	| { id: string; startAlias: string }
	| { error: Dependency };

/** Why there is no data about a Discord server. Only "unknownServer" says something about its ID. */
export type GuildProblem = "unknownServer" | "unknown" | Dependency;

export type GuildAnswer =
	| { status: "ok"; data: GuildData }
	| { status: "error"; reason: GuildProblem };

/** When the map is posted: at every turn and move, only when someone asks for it, or not at all */
export type MapMode = "automatic" | "request" | "off";

/** What a tab tells about the map it can draw */
export interface MapSharing {
	channelId: string;
	token: string;
	mode: MapMode;
	roomUrl: string;
}

export interface MapRequest {
	channelId: string;
	requestId: string;
}

export interface ServerToClientEvents {
	/** Sent at every connection and every change */
	status: (status: "ok" | Dependency) => void;
	/** The channels of a server may have changed */
	updateGuild: (guildId: string | null) => void;
	initUpdate: (channelId: string) => void;
	/** Asks for a picture, which is answered once it was uploaded or failed */
	drawMap: (request: MapRequest, answer: () => void) => void;
}

/** What the extension should send. Anyone can connect, so the backend has to check all of it. */
export interface ClientToServerEvents {
	getChannels: (guildId: string, answer: (answer: GuildAnswer) => void) => void;
	mapSharing: (sharing: MapSharing, answer: (problem: "unlinked") => void) => void;
}

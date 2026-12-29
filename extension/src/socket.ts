import { io } from "socket.io-client";
import room from "./managers/ChannelConnection";
import tokenManager from "./managers/TokenManager";

export const socket = io(import.meta.env.DEV ? "http://localhost:3000" : "", { transports: ["websocket", "polling", "flashsocket"] });

socket.connect();
export interface CombatantData {
	name: string;
	// generic or monsters
	hpStatus?: string;

	// Player character
	hp?: number;
	maxHp?: number;
	thp?: number;
	/** Left out for everyone who may not be a player character */
	ac?: number;

	// Anyone
	conditions?: string;
	isCurrentTurn?: string;

	/** Part of a group which Avrae shows as one line, so everything but the turn is the last known state */
	isHidden?: boolean;
	initiative?: number;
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

// Catch up with what was missed while the connection was gone
socket.on("connect", () => {
	if (room.channelId !== "")
		tokenManager.syncTokens();
});

socket.on("initUpdate", async (channelId) => {
	if (channelId === room.channelId) {
		tokenManager.runEffects();
	}
});

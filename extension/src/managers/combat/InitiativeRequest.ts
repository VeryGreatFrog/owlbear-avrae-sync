/* Asks the server for the initiative of a channel */
import type { CombatantData, InitiativeAnswer, Shortened } from "../../types";
import { isPlainObject } from "../../helper";

// How long the server gets to answer, as the updates after it have to wait for it
const fetchTimeoutMs = 15_000;

/** What is known about the combat in a channel */
export interface Combat {
	/** Whether there is a combat in the channel. Only "ended" is certain: "none" can also mean that Avrae's message was unpinned. */
	status: "none" | "active" | "ended";
	/** Which combat that is, or was. It stays the same when Avrae moves the combat to a new message. */
	combatId: string;
	/** Everyone in the combat, by name */
	combatants: Record<string, CombatantData>;
	/** Zero until the first turn */
	round: number;
	/** What Avrae left out of its message */
	shortened: Shortened;
	/** Everyone who died in the combat, also after they were removed from it */
	dead: string[];
}

export const nothingShortened: Shortened = { notesHidden: false, nearlyFull: false, groups: [] };

/** The state of a channel without a combat */
export const createNoCombat = (): Combat => ({ status: "none", combatId: "", combatants: {}, round: 0, shortened: nothingShortened, dead: [] });

/** Whether this is an answer of the server. After an update of the server, a page which is still open may not understand it. */
const isInitiativeAnswer = (data: unknown): data is InitiativeAnswer => {
	if (!isPlainObject(data))
		return false;
	if (typeof data.error === "string")
		return true;
	if (typeof data.combatId !== "string" || !Array.isArray(data.dead))
		return false;
	return data.ended === true || (typeof data.round === "number"
		&& isPlainObject(data.combatants) && Object.values(data.combatants).every(isPlainObject)
		&& isPlainObject(data.shortened) && Array.isArray(data.shortened.groups));
};

/** Get the combat in a channel. This fails when the server can't answer, as that says nothing about the combat. */
export const requestCombat = async (channelId: string): Promise<Combat> => {
	const response = await fetch(`/api/getInit/${channelId}`, { signal: AbortSignal.timeout(fetchTimeoutMs) });
	if (!response.ok)
		throw new Error(`The server responded with status ${response.status}`);
	const data: unknown = await response.json();
	if (!isInitiativeAnswer(data))
		throw new Error("The server sent something else than an initiative");

	// Without an active initiative the server answers { error: "message" }
	if ("error" in data)
		return createNoCombat();
	const { combatId, dead } = data;
	if ("ended" in data)
		return { ...createNoCombat(), status: "ended", combatId, dead };
	const { combatants, round, shortened } = data;
	return { status: "active", combatId, combatants, round, shortened, dead };
};

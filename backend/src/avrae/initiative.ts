/*
 * Keeps track of a combat from one version of its initiative message to the next.
 * Avrae leaves things out of that message in three ways, see get_summary in
 * https://github.com/avrae/avrae/blob/nightly/cogs5e/initiative/combat.py and group.py:
 * - A group with more than 7 members is always one line, "12: Goblins (8 combatants)".
 * - When the message would be longer than 2000 characters, the AC, effects and notes of everyone are left out.
 * - When it is still too long after that, Discord refuses the edit and the message stays as it was.
 * What is left out is filled in with what earlier versions of the message said.
 */
import type { Initiative } from "../contract.js";
import type { TrackedCombatant } from "./message.js";
import { parseInitiative } from "./message.js";

// The most characters Discord allows in a message
const maxLength = 2000;
// From this length on, a few more combatants could make the shortened message too long as well
const nearlyFullLength = 1900;

/** The initiative, completed with what earlier versions of the message said */
export interface InitiativeState {
	/** Zero until the first turn. Not set in states which were saved before this was tracked. */
	round?: number;
	combatants: TrackedCombatant[];
	/** Whether the AC, effects and notes of everyone are left out */
	notesHidden: boolean;
	/** Whether Avrae may soon be unable to update the message at all */
	nearlyFull: boolean;
}

/** Whether the notes were left out, instead of nobody having any */
const areNotesHidden = (content: string, combatants: TrackedCombatant[], known: Map<string, TrackedCombatant>) => {
	if (combatants.length === 0 || combatants.some(combatant => combatant.notes !== undefined))
		return false;

	// Avrae always shows the AC with exact health, so these only lose it when the notes are left out
	const exact = combatants.filter(combatant => combatant.maxHp);
	if (exact.some(({ name }) => known.get(name)?.ac !== undefined))
		return true;
	// Not seen before, or added without an AC. The latter is rare, and unlikely to fill a message on its own.
	if (exact.length > 0 && content.length > maxLength * 0.3)
		return true;

	// Notes can also all end at once. Compare with how long the message would be if they had not,
	// with some room for the change which made it too long.
	const notesLength = combatants.reduce((total, { name }) => total + (known.get(name)?.notes?.length ?? 0), 0);
	return notesLength > 0 && content.length + notesLength > maxLength * 0.8;
};

/** Drop the effects which must have ended since they were last seen */
const dropExpired = (conditions: string | undefined, elapsedRounds: number) => {
	const isActive = (effect: string) => {
		const rounds = effect.match(/\[(\d+) rounds?\]/)?.[1];
		if (rounds !== undefined)
			return elapsedRounds <= Number.parseInt(rounds);
		return !effect.includes("[until ") || elapsedRounds <= 1;
	};
	return conditions?.split(", ").filter(isActive).join(", ") || undefined;
};

/** Read a message, and fill in what Avrae left out of it with the state before it */
export const readInitiative = (content: string, previous?: InitiativeState): InitiativeState => {
	const { round, listed } = parseInitiative(content);
	const before = previous?.combatants ?? [];
	const known = new Map(before.filter(combatant => combatant.groupSize === undefined).map(combatant => [combatant.name, combatant]));
	const listedNames = new Set(listed.map(combatant => combatant.name));

	const withLastNotes = (combatant: TrackedCombatant): TrackedCombatant => {
		const last = known.get(combatant.name);
		return {
			...combatant,
			ac: last?.ac,
			conditions: dropExpired(last?.conditions, round - (last?.notesRound ?? round)),
			notes: last?.notes,
			notesRound: last?.notesRound
		};
	};

	const notesHidden = areNotesHidden(content, listed.filter(combatant => combatant.groupSize === undefined), known);

	// Combatants which are no longer listed either left the combat, or are in a group which is now one line
	const collapsedNames = new Set(listed.filter(combatant => combatant.groupSize !== undefined).map(combatant => combatant.name));
	const missing = [...known.values()].filter(({ name }) => !listedNames.has(name));
	const unplaced = missing.filter(({ group }) => group === undefined || !collapsedNames.has(group));

	const combatants = listed.flatMap((combatant) => {
		if (combatant.groupSize === undefined)
			return notesHidden ? withLastNotes(combatant) : { ...combatant, notesRound: round };

		const { name, groupSize, isCurrentTurn } = combatant;
		const sizeBefore = before.find(other => other.name === name && other.groupSize !== undefined)?.groupSize
			?? before.filter(other => other.group === name).length;
		// Someone who disappeared while the group grew was most likely moved into it
		const joined = unplaced.splice(0, Math.max(0, groupSize - sizeBefore));
		const members = [...missing.filter(({ group }) => group === name), ...joined]
			.map(member => withLastNotes({ ...member, group: name, isHidden: true, isCurrentTurn }));
		return [combatant, ...members];
	});

	return {
		round,
		combatants,
		notesHidden,
		nearlyFull: content.length >= nearlyFullLength && !listed.some(combatant => combatant.notes !== undefined)
	};
};

/**
 * Whether this looks like a player character. Avrae does not say who is one, so when in doubt the answer is no:
 * - Avrae hides the exact health of creatures, unless the DM adds them with "-h True".
 * - Creatures get a numbered name by default, like "GO1".
 * Being in a group says nothing, as characters can also be in one, for example with their companions.
 * A visible creature which the DM gave a name of its own can not be told apart. Its AC is also public in Discord.
 */
const isLikelyPlayer = ({ name, maxHp }: TrackedCombatant) =>
	maxHp !== undefined && maxHp > 0 && !/\d$/.test(name);

const isDead = ({ hpStatus }: TrackedCombatant) => hpStatus === "Dead" || hpStatus === "Very Dead";

/** The names of everyone who died in the combat, also after they were removed from it. A name can be used again for someone who is alive. */
export const updateDead = (dead: string[], { combatants }: InitiativeState) => {
	const listed = new Set(combatants.map(({ name }) => name));
	return [...dead.filter(name => !listed.has(name)), ...combatants.filter(isDead).map(({ name }) => name)];
};

/** The initiative as the extension gets it. The AC is only included for player characters, which are marked as such. */
export const toResponse = ({ round = 0, combatants, notesHidden, nearlyFull }: InitiativeState): Initiative => ({
	round,
	combatants: Object.fromEntries(combatants.map((tracked) => {
		const { notes, notesRound, ac, ...rest } = tracked;
		const combatant = { ...rest, isConditionsOutdated: notesHidden || tracked.isHidden || undefined };
		const shown = isLikelyPlayer(tracked)
			? { ...combatant, ac, isPlayer: true }
			: combatant;
		return [combatant.name, shown];
	})),
	shortened: {
		notesHidden,
		nearlyFull,
		groups: combatants.flatMap(({ name, groupSize: size }) => size === undefined
			? []
			: [{ name, size, known: combatants.filter(({ isHidden, group }) => isHidden && group === name).length }])
	}
});

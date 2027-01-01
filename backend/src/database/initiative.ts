/*
 * Reads the initiative message of Avrae. Avrae leaves things out of it in three ways, see get_summary in
 * https://github.com/avrae/avrae/blob/nightly/cogs5e/initiative/combat.py and group.py:
 * - A group with more than 7 members is always one line, "12: Goblins (8 combatants)".
 * - When the message would be longer than 2000 characters, the AC, effects and notes of everyone are left out.
 * - When it is still too long after that, Discord refuses the edit and the message stays as it was.
 * What is left out is filled in with what earlier versions of the message said.
 */

import type { CombatantData, Initiative } from "../contract.js";

// The most characters Discord allows in a message
const maxLength = 2000;
// From this length on, a few more combatants could make the shortened message too long as well
const nearlyFullLength = 1900;

/**
 * The first line is "Current initiative: 12 (round 1)", or starts with the name of the combat when it has one.
 * The line of "=" below it is as long as that first line. A name can have anything in it, also more "=" signs.
 */
const initiativePattern = /^```md\n[\s\S]*?: -?\d+ \(round (-?\d+)\)\n=+\n([\s\S]*)$/;

/** Whether this is the message Avrae shows a combat in, and not something else it posted */
export const isInitiative = (content: string) =>
	content.startsWith("```Awaiting combatants...```") || initiativePattern.test(content);

/** Avrae adds this line at "!init end", before it unpins the message */
export const isEnded = (content: string) => content.trimEnd().endsWith("```-----COMBAT ENDED-----```");

/** What has to be remembered about a combatant, next to what the extension gets to see */
interface TrackedCombatant extends Omit<CombatantData, "isPlayer"> {
	/** Everything Avrae shows after the health: the AC, effects and notes */
	notes?: string;
	/** The round in which the notes were last seen */
	notesRound?: number;
}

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

/** Read what is between the < and >: "4/10 HP", "4/10 HP, 5 temp", "None" or a status like "Healthy" */
const parseHealth = (health: string) => {
	if (!health.includes("HP"))
		return { hpStatus: health.includes("None") ? "None" : health };
	const [current = "", temp = ""] = health.replace("HP", "").replace("temp", "").split(",");
	const [hp = "", maxHp = ""] = current.split("/");
	return {
		hp: Number.parseInt(hp) || 0,
		maxHp: Number.parseInt(maxHp) || 0,
		thp: health.includes("temp") ? Number.parseInt(temp) : undefined
	};
};

const parseCombatant = (combatant: string): TrackedCombatant => {
	const name = combatant.match(/^#*\s*(?:-?\d+:\s*)?([^\s<]+(?:\s[^\s<]+)*)/)?.[1]?.replace("- ", "") ?? "";
	const ac = combatant.match(/AC\s+(\d+)/)?.[1];

	// Effects can have brackets in their own name, so read up to the last one
	const effects = combatant.match(/<[^<>]+>\s*\((.*)\)/)?.[1]?.replace(/^AC\s+\d+(?:,\s*|$)/, "");
	return {
		name,
		...parseHealth(combatant.match(/<([^<>]+)>/)?.[1] ?? ""),
		ac: ac === undefined ? undefined : Number.parseInt(ac),
		conditions: effects ? effects.toLowerCase() : undefined,
		notes: combatant.match(/<[^<>]+>\s*(\(.*)/)?.[1]
	};
};

/** Read what is literally in the message */
const parseList = (list: string): TrackedCombatant[] => {
	const combatants: TrackedCombatant[] = [];

	let group: { name: string; initiative?: number; isCurrentTurn: boolean } | undefined;
	for (const line of list.split("\n")) {
		const text = line.trim();
		const isCurrentTurn = text.startsWith("#");
		const initiativeMatch = text.match(/^(?:# *)?(-?\d+):/)?.[1];
		const initiative = initiativeMatch === undefined ? undefined : Number.parseInt(initiativeMatch);

		// All real combatants include <4/10> or <Healthy> or <None>. Names of group do not have it. It is possible to name a group with a < in it but that aside for now.
		if (!text.includes("<")) {
			const header = text.match(/^(?:# *)?-?\d+: (.+)$/)?.[1];
			if (header === undefined)
				continue;

			const [, name, size] = header.match(/^(.+) \((\d+) combatants\)$/) ?? [];
			if (name !== undefined && size !== undefined) {
				group = undefined;
				combatants.push({
					name,
					initiative,
					groupSize: Number.parseInt(size),
					isCurrentTurn: isCurrentTurn || undefined
				});
			}
			else {
				group = { name: header, initiative, isCurrentTurn };
			}
			continue;
		}

		// The members of a group are the only lines which start with a dash instead of an initiative
		if (!text.startsWith("- "))
			group = undefined;
		combatants.push({
			...parseCombatant(text),
			initiative: initiative ?? group?.initiative,
			group: group?.name,
			isCurrentTurn: isCurrentTurn || group?.isCurrentTurn || undefined
		});
	}
	return combatants;
};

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
	const [, roundText = "0", list = ""] = content.match(initiativePattern) ?? [];
	// The last line also has the end of the code block
	const listed = parseList(list.replace(/```$/, ""));
	const round = Math.max(0, Number.parseInt(roundText));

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
	const missing = [
		...known.values()
	].filter(({ name }) => !listedNames.has(name));
	const unplaced = missing.filter(({ group }) => group === undefined || !collapsedNames.has(group));

	const combatants = listed.flatMap((combatant) => {
		if (combatant.groupSize === undefined) {
			return [
				notesHidden
					? withLastNotes(combatant)
					: { ...combatant, notesRound: round }
			];
		}

		const { name, groupSize, isCurrentTurn } = combatant;
		const sizeBefore = before.find(other => other.name === name && other.groupSize !== undefined)?.groupSize
			?? before.filter(other => other.group === name).length;
		// Someone who disappeared while the group grew was most likely moved into it
		const joined = unplaced.splice(0, Math.max(0, groupSize - sizeBefore));
		const members = [
			...missing.filter(({ group }) => group === name),
			...joined
		]
			.map(member => withLastNotes({
				...member,
				group: name,
				isHidden: true,
				isCurrentTurn
			}));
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
 * - Groups are meant for creatures.
 * - Creatures get a numbered name by default, like "GO1".
 * A visible creature which the DM gave a name of its own can not be told apart. Its AC is also public in Discord.
 */
const isLikelyPlayer = ({ name, maxHp, group }: TrackedCombatant) =>
	maxHp !== undefined && maxHp > 0 && group === undefined && !/\d$/.test(name);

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

/*
 * Reads the initiative message of Avrae. Avrae leaves things out of it in three ways, see get_summary in
 * https://github.com/avrae/avrae/blob/nightly/cogs5e/initiative/combat.py and group.py:
 * - A group with more than 7 members is always one line, "12: Goblins (8 combatants)".
 * - When the message would be longer than 2000 characters, the AC, effects and notes of everyone are left out.
 * - When it is still too long after that, Discord refuses the edit and the message stays as it was.
 * What is left out is filled in with what earlier versions of the message said.
 */

// The most characters Discord allows in a message
const maxLength = 2000;
/** Whether this is the message Avrae shows a combat in, and not something else it posted */
export const isInitiative = (content: string) =>
	content.startsWith("```Awaiting combatants...```") || /^```md\n.*: -?\d+ \(round -?\d+\)\n=+\n/.test(content);

/** Avrae adds this line at "!init end", before it unpins the message */
export const isEnded = (content: string) => content.trimEnd().endsWith("```-----COMBAT ENDED-----```");

// From this length on, a few more combatants could make the shortened message too long as well
const nearlyFullLength = 1900;

export interface CombatantData {
	name: string;
	/** The members of a group have that of the group */
	initiative?: number;
	// generic or monsters
	hpStatus?: string;

	// Player character
	hp?: number;
	maxHp?: number;
	thp?: number;
	ac?: number;

	// Anyone
	conditions?: string;
	isCurrentTurn?: boolean;

	/** Part of a group which Avrae shows as one line, so everything but the turn is the last known state */
	isHidden?: boolean;
	/** The name of the group it is in */
	group?: string;
	/** Only set for a group which Avrae shows as one line: how many combatants are in it */
	groupSize?: number;
}

/** What has to be remembered about a combatant, next to what the extension gets to see */
interface TrackedCombatant extends CombatantData {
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

const parseCombatant = (combatant: string): TrackedCombatant => {
	let hpStatus;
	let hp;
	let thp;
	let maxHp;
	let ac;
	let conditions;

	const nameMatch = combatant.match(/^#*\s*(?:-?\d+:\s*)?([^\s<]+(?:\s[^\s<]+)*)/);
	let name = "";
	if (nameMatch && nameMatch.length >= 2)
		name = nameMatch[1].replace("- ", "");

	let health = "";
	const healthMatch = combatant.match(/<([^<>]+)>/);
	if (healthMatch && healthMatch.length >= 2)
		health = healthMatch[1];

	if (health.includes("HP")) {
		if (health.includes("temp")) {
			const [current, temp] = health.replace("HP", "").replace("temp", "").split(",");

			hp = Number.parseInt(current.split("/")[0]) || 0;
			maxHp = Number.parseInt(current.split("/")[1]) || 0;
			thp = Number.parseInt(temp);
		}
		else {
			const current = health.replace("HP", "").replace("temp", "");
			hp = Number.parseInt(current.split("/")[0]) || 0;
			maxHp = Number.parseInt(current.split("/")[1]) || 0;
		}
	}
	else if (health.includes("None")) {
		hpStatus = "None";
	}
	else {
		hpStatus = health;
	}

	const acMatch = combatant.match(/AC\s+(\d+)/);
	if (acMatch && acMatch.length >= 2) {
		ac = Number.parseInt(acMatch[1]);
	}

	// Effects can have brackets in their own name, so read up to the last one
	const effects = combatant.match(/<[^<>]+>\s*\((.*)\)/)?.[1].replace(/^AC\s+\d+(?:,\s*|$)/, "");
	if (effects)
		conditions = effects.toLowerCase();

	const notes = combatant.match(/<[^<>]+>\s*(\(.*)/)?.[1];
	return {
		name,
		hpStatus,
		hp,
		maxHp,
		thp,
		ac,
		conditions,
		notes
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

			const collapsed = header.match(/^(.+) \((\d+) combatants\)$/);
			if (collapsed) {
				group = undefined;
				combatants.push({
					name: collapsed[1],
					initiative,
					groupSize: Number.parseInt(collapsed[2]),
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
	// The last line also has the end of the code block
	const listed = parseList((content.split("===============================")[1] ?? "").replace(/```$/, ""));
	const round = Number.parseInt(content.match(/\(round (\d+)\)/)?.[1] ?? "") || 0;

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
export const isLikelyPlayer = ({ name, maxHp, group }: TrackedCombatant) =>
	maxHp !== undefined && maxHp > 0 && group === undefined && !/\d$/.test(name);

/** The initiative as the extension gets it. The AC is only included for player characters. */
export const toResponse = ({ round, combatants, notesHidden, nearlyFull }: InitiativeState) => ({
	round,
	combatants: Object.fromEntries(combatants.map((tracked) => {
		const { notes, notesRound, ac, ...combatant } = tracked;
		const shown = isLikelyPlayer(tracked)
			? { ...combatant, ac }
			: combatant;
		return [combatant.name, shown];
	})),
	shortened: {
		notesHidden,
		nearlyFull,
		groups: combatants.filter(({ groupSize }) => groupSize !== undefined).map(({ name, groupSize }) => ({
			name,
			size: groupSize,
			known: combatants.filter(({ isHidden, group }) => isHidden && group === name).length
		}))
	}
});

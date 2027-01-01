/* Recognizes and reads the messages of Avrae, going by their exact text */
import type { CombatantData } from "../contract.js";

/** The Discord user ID of Avrae */
export const avraeId = "261302296103747584";

/** Avrae always says this in the channel at "!init end", also when it could not mark the initiative message */
export const endedText = "Combat ended.";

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
export interface TrackedCombatant extends Omit<CombatantData, "isPlayer"> {
	/** Everything Avrae shows after the health: the AC, effects and notes */
	notes?: string;
	/** The round in which the notes were last seen */
	notesRound?: number;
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

/** Read the round and the combatants in the message of a combat. Both are empty until someone joins. */
export const parseInitiative = (content: string) => {
	const [, round = "0", list = ""] = content.match(initiativePattern) ?? [];
	return {
		round: Math.max(0, Number.parseInt(round)),
		// The last line also has the end of the code block
		listed: parseList(list.replace(/```$/, ""))
	};
};

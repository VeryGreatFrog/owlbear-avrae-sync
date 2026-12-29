/** A combatant as the backend sends it, see backend/src/database/initiative.ts */
export interface CombatantData {
	name: string;
	/** Instead of the numbers, for combatants whose health is private */
	hpStatus?: string;
	hp?: number;
	maxHp?: number;
	thp?: number;
	/** Left out for everyone who may not be a player character */
	ac?: number;
	/** Whether this is most likely a player character, as Avrae does not say so */
	isPlayer?: boolean;
	conditions?: string;
	isCurrentTurn?: boolean;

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

import type { Controller } from "./combats.js";
import { collections } from "./database.js";

/** The character which someone chose for their personal map */
export interface MapCharacter {
	channelId: string;
	userId: string;
	name: string;
}

export const normalizeName = (name: string) => name.toLowerCase().replaceAll(" ", "");

export const saveCharacter = async (channelId: string, userId: string, name: string) => {
	await collections.mapCharacters?.updateOne({ channelId, userId }, { $set: { name } }, { upsert: true });
};

interface Combat {
	/** Everyone in the message of Avrae */
	combatants: { name: string; isPlayer: boolean }[];
	controllers: Controller[];
}

/** Which combatant belongs to someone: the one they chose, or else their only character according to Avrae */
export const findCharacter = async (channelId: string, userId: string, { combatants, controllers }: Combat) => {
	const chosen = await collections.mapCharacters?.findOne({ channelId, userId });
	if (chosen && combatants.some(({ name }) => name === chosen.name))
		return chosen.name;

	const own = combatants.filter(({ name }) => controllers.some(controller => controller.userId === userId && controller.name === name));
	const players = own.filter(({ isPlayer }) => isPlayer);
	const candidates = players.length > 0 ? players : own;
	// With more of them, only the player knows which one is meant
	return candidates.length === 1 ? candidates[0]?.name : undefined;
};

/* Remembers in each scene which combat its tokens show, to find out what happened while nobody had the room open */
import OBR from "@owlbear-rodeo/sdk";
import { getPluginId, isPlainObject } from "../../helper";

const followedKey = getPluginId("followedCombat");

interface SavedCombat {
	/** The combat, as the backend calls it */
	id: string;
	/** Everyone whose death was already shown. A skull which the GM removed after that should not come back. */
	dead: string[];
}

// By the ID of the combat, for players who may not save it in the scene. It then lasts until they close the room.
const unsaved = new Map<string, string[]>();

const readSavedCombat = async (): Promise<SavedCombat | undefined> => {
	const saved = (await OBR.scene.getMetadata())[followedKey];
	if (!isPlainObject(saved) || typeof saved.id !== "string" || !Array.isArray(saved.dead))
		return undefined;
	return { id: saved.id, dead: saved.dead.filter((name): name is string => typeof name === "string") };
};

/** The combat in the channel, compared with the one which the tokens in this scene show */
export interface FollowedCombat {
	/** Whether the tokens did not show this combat yet */
	isNew: boolean;
	/** Everyone whose death was not shown yet */
	newDead: string[];
	/** Remember that the tokens show this combat now. Leave out the deaths which could not be drawn yet. */
	save: (pendingDeaths: string[]) => Promise<void>;
}

/** Only for whoever draws on the tokens */
export const readFollowedCombat = async (id: string, dead: string[]): Promise<FollowedCombat> => {
	const saved = await readSavedCombat();
	const unsavedDead = unsaved.get(id);
	const known = unsavedDead ? { id, dead: unsavedDead } : saved?.id === id ? saved : undefined;
	return {
		isNew: known === undefined,
		newDead: dead.filter(name => !known?.dead.includes(name)),
		save: async (pendingDeaths) => {
			const shown = dead.filter(name => !pendingDeaths.includes(name));
			if (JSON.stringify(shown) === JSON.stringify(known?.dead))
				return;
			try {
				await OBR.scene.setMetadata({ [followedKey]: { id, dead: shown } satisfies SavedCombat });
				unsaved.clear();
			}
			catch (error) {
				console.error("Could not save which combat the tokens show", error);
				unsaved.set(id, shown);
			}
		}
	};
};

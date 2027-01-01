/*
 * Deletes the tokens of dead creatures, and can put them back. Only a GM can do this.
 * It goes by the skulls, as those stay on the tokens after the combat.
 */
import type { Item, Layer } from "@owlbear-rodeo/sdk";
import OBR from "@owlbear-rodeo/sdk";
import { computed, shallowReactive, shallowRef, watch } from "vue";
import { isPlayerGM } from "../../helper";
import tokenManager from "../combat/TokenManager";
import { getDeadCombatant, isMarker } from "../markers/Markers";
import { noteUse } from "../Uses";
import nameLinks from "./NameLinks";
import { isCharacterToken } from "./Tokens";

interface DeadToken {
	id: string;
	/** Whose death the skull on it shows */
	name: string;
}

const deleting = shallowReactive({
	isBusy: false,
	/** The tokens which were deleted last, with what was drawn on them */
	last: [] as Item[]
});

export default deleting;

// Everything in the open scene
const sceneItems = shallowRef<Item[]>([]);

/** The tokens with a skull, except for those of player characters */
const findDeadTokens = (items: Item[]): DeadToken[] => {
	const names = new Map(items.flatMap((item) => {
		const name = getDeadCombatant(item);
		return name === undefined || item.attachedTo === undefined ? [] : [[item.attachedTo, name] as const];
	}));
	const { combatants } = tokenManager;
	return items.filter(isCharacterToken).flatMap((item) => {
		const name = names.get(item.id);
		if (name === undefined)
			return [];
		// The token can belong to someone else by now
		const current = nameLinks.findCombatantName(item, Object.keys(combatants));
		const isPlayer = [name, current].some(other => other !== undefined && combatants[other]?.isPlayer === true);
		return isPlayer ? [] : [{ id: item.id, name }];
	});
};

export const deadTokens = computed(() => findDeadTokens(sceneItems.value));

/**
 * Whether this is a creature for sure, as Avrae numbers those, like GO1. A player character with hidden health
 * also gets a skull, and looks the same as a creature with a name of its own. So the GM has to choose those.
 */
export const isNumbered = (name: string) => /\d$/.test(name);

/** How many deleted tokens can be put back */
export const undoableCount = computed(() => deleting.last.filter(isCharacterToken).length);

// What can be a token of its own, like a player character who rides the creature
const ownLayers: Layer[] = ["CHARACTER", "MOUNT", "PROP"];

/** Split what belongs to these tokens, like the skull, from what is only attached to it and should stay */
const findAttachments = (tokenIds: string[], items: Item[]) => {
	const ids = new Set(tokenIds);
	const isAttached = ({ id, attachedTo }: Item) => attachedTo !== undefined && ids.has(attachedTo) && !ids.has(id);
	const isOwn = (item: Item) => ownLayers.includes(item.layer) && !isMarker(item);
	let found = items.filter(item => isAttached(item) && !isOwn(item));
	while (found.length > 0) {
		found.forEach(({ id }) => ids.add(id));
		found = items.filter(item => isAttached(item) && !isOwn(item));
	}
	return { toDelete: items.filter(({ id }) => ids.has(id)), toDetach: items.filter(isAttached) };
};

const deleteTokens = async (tokenIds: string[]) => {
	const items = await OBR.scene.items.getItems();
	// Someone can be healed in the meantime
	const ids = findDeadTokens(items).map(({ id }) => id).filter(id => tokenIds.includes(id));
	if (ids.length === 0)
		return;
	const { toDelete, toDetach } = findAttachments(ids, items);
	if (toDetach.length > 0) {
		await OBR.scene.items.updateItems(toDetach.map(({ id }) => id), (drafts) => {
			for (const draft of drafts)
				draft.attachedTo = undefined;
		});
	}
	await OBR.scene.items.deleteItems(toDelete.map(({ id }) => id));
	deleting.last = toDelete;
	noteUse("deleteDead");
};

const restoreTokens = async () => {
	const existing = new Set((await OBR.scene.items.getItems()).map(({ id }) => id));
	const toAdd = deleting.last.filter(({ id }) => !existing.has(id));
	if (toAdd.length > 0)
		await OBR.scene.items.addItems(toAdd);
	deleting.last = [];
};

/** Run one of these at a time, and not while the tokens are being drawn */
const run = (action: () => Promise<void>, errorMessage: string) => {
	if (deleting.isBusy)
		return;
	deleting.isBusy = true;
	tokenManager.queueUpdate(async () => {
		try {
			if (await isPlayerGM() && await OBR.scene.isReady())
				await action();
		}
		catch (error) {
			console.error(errorMessage, error);
			await OBR.notification.show(errorMessage, "ERROR");
		}
		finally {
			deleting.isBusy = false;
		}
	});
};

/** Delete these tokens, as far as they still belong to dead creatures */
export const deleteDeadTokens = (tokenIds: string[]) => run(async () => deleteTokens(tokenIds), "Could not delete the tokens.");

/** Put the tokens back which were deleted last */
export const undoDeleting = () => run(restoreTokens, "Could not put the tokens back.");

export const initDeadTokens = async () => {
	OBR.scene.items.onChange(items => sceneItems.value = items);
	const loadScene = async (isReady: boolean) => {
		sceneItems.value = isReady ? await OBR.scene.items.getItems() : [];
	};
	OBR.scene.onReadyChange((isReady) => {
		// The tokens belong in the scene they came from
		deleting.last = [];
		void loadScene(isReady);
	});
	await loadScene(await OBR.scene.isReady());

	// The dead of an earlier fight should not come back with one click
	watch(() => tokenManager.combatId, (combatId) => {
		if (combatId !== "")
			deleting.last = [];
	});
};

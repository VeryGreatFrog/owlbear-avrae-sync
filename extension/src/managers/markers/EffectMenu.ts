/* Shows what the effect icons on a token mean in the menu of that token, as Owlbear does not tell extensions what the mouse is over */
import type { Item } from "@owlbear-rodeo/sdk";
import OBR from "@owlbear-rodeo/sdk";
import { createQueue, getPluginId } from "../../helper";
import { getShownEffect } from "./Markers";

// The height of a part of the menu is fixed, so there is one for each number of effects. With more than this, it scrolls.
const maxRows = 6;
// The same as in token-effects.html
const rowHeight = 36;

/** The IDs of the tokens with effects, by how many rows they need */
const groupByRows = (items: Item[]) => {
	const counts = new Map<string, number>();
	for (const item of items) {
		const rows = getShownEffect(item)?.effects.length ?? 0;
		if (item.attachedTo !== undefined && rows > 0)
			counts.set(item.attachedTo, (counts.get(item.attachedTo) ?? 0) + rows);
	}
	const groups = Array.from({ length: maxRows }, (): string[] => []);
	for (const [id, count] of counts)
		groups[Math.min(count, maxRows) - 1]?.push(id);
	return groups.map(ids => ids.sort());
};

// The tokens each menu was last made for
const shown = Array.from({ length: maxRows }).fill("");

const updateMenu = async (items: Item[]) => {
	for (const [index, ids] of groupByRows(items).entries()) {
		const key = ids.join();
		if (key === shown[index])
			continue;
		const rows = index + 1;
		const id = getPluginId(`effects/${rows}`);
		await OBR.contextMenu.remove(id);
		if (ids.length > 0) {
			await OBR.contextMenu.create({
				id,
				icons: [{
					icon: "/icons/effects.svg",
					label: "Effects",
					filter: { max: 1, every: ids.map(value => ({ key: "id", value, coordinator: "||" })) }
				}],
				embed: { url: "/token-effects.html", height: rows * rowHeight }
			});
		}
		shown[index] = key;
	}
};

const queue = createQueue();

const queueUpdate = (items: Item[]) => {
	queue(async () => updateMenu(items)).catch(error => console.error("Could not change the effects in the menu of the tokens", error));
};

/** Add the effects to the menu of tokens which have any, for everyone in the room */
export const initEffectMenu = async () => {
	const loadScene = async (isReady: boolean) => queueUpdate(isReady ? await OBR.scene.items.getItems() : []);
	OBR.scene.items.onChange(queueUpdate);
	OBR.scene.onReadyChange(isReady => void loadScene(isReady));
	await loadScene(await OBR.scene.isReady());
};

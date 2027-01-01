import type { Item } from "@owlbear-rodeo/sdk";
import OBR from "@owlbear-rodeo/sdk";

/** Run something with everything in the open scene, now and at every change. Without an open scene that is nothing. */
export const watchSceneItems = async (listener: (items: Item[]) => void) => {
	const load = async (isReady: boolean) => listener(isReady ? await OBR.scene.items.getItems() : []);
	OBR.scene.items.onChange(listener);
	OBR.scene.onReadyChange(isReady => void load(isReady));
	await load(await OBR.scene.isReady());
};

import type { Vector2 } from "@owlbear-rodeo/sdk";
import OBR from "@owlbear-rodeo/sdk";

/** Get the reverse domain name id for this plugin at a given path */
export const getPluginId = (path: string) =>
	// Keeps the old name of the project, as the markers, settings and name links saved in rooms use it
	`verygreatfrog.owlbear.avrae-sync/${path}`;

export const isPlainObject = (item: unknown): item is Record<string, unknown> =>
	item !== null && typeof item === "object" && item.constructor === Object;

/** Whether this has an x and a y, like a place or a scale */
export const isPosition = (value: unknown): value is Vector2 =>
	isPlainObject(value) && Number.isFinite(value.x) && Number.isFinite(value.y);

export const capitalizeFirstLetter = (string: string) => string.charAt(0).toUpperCase() + string.slice(1);

/** Whether this is the extension of a GM. Everyone in the room gets the same updates, but only a GM may change things. */
export const isPlayerGM = async () => await OBR.player.getRole() === "GM";

/** Whether the text was copied. Browsers can refuse this, like when the click was outside of the extension. */
export const copyText = async (text: string) => {
	try {
		await navigator.clipboard.writeText(text);
		return true;
	}
	catch {
		return false;
	}
};

/** Make a function which runs tasks one at a time, in the order they came in. When one fails, the next ones still run. */
export const createQueue = () => {
	let last: Promise<unknown> = Promise.resolve();
	return async <T>(task: () => Promise<T>) => {
		const result = last.then(task);
		last = result.catch(() => {});
		return result;
	};
};

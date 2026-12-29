import OBR from "@owlbear-rodeo/sdk";

/** Get the reverse domain name id for this plugin at a given path */
export const getPluginId = (path: string) =>
	// Keeps the old name of the project, as the markers, settings and name links saved in rooms use it
	`verygreatfrog.owlbear.avrae-sync/${path}`;

export const isPlainObject = (item: unknown): item is Record<keyof any, unknown> =>
	item !== null && typeof item === "object" && item.constructor === Object;

export const capitalizeFirstLetter = (string: string) => string.charAt(0).toUpperCase() + string.slice(1);

/** Whether this is the extension of a GM. Everyone in the room gets the same updates, but only a GM may change things. */
export const isPlayerGM = async () => await OBR.player.getRole() === "GM";

/** Get the reverse domain name id for this plugin at a given path */
export function getPluginId(path: string) {
	// Keeps the old name of the project, as the markers, settings and name links saved in rooms use it
	return `verygreatfrog.owlbear.avrae-sync/${path}`;
}

export function isPlainObject(
	item: unknown
): item is Record<keyof any, unknown> {
	return (
		item !== null && typeof item === "object" && item.constructor === Object
	);
}

export function capitalizeFirstLetter(string: string) {
	return string.charAt(0).toUpperCase() + string.slice(1);
}

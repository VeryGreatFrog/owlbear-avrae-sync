/* What this extension remembers in the browser of this player. Some browsers block that inside Owlbear: choices then work until the room is closed. */

/** Read what was saved, or nothing when there is nothing which can be read */
export const readStored = (key: string): unknown => {
	try {
		return JSON.parse(localStorage.getItem(key) ?? "null");
	}
	catch {
		return null;
	}
};

/** Save something which can be written as JSON. Without a value, what was saved is removed. */
export const store = (key: string, value?: unknown) => {
	try {
		if (value === undefined)
			localStorage.removeItem(key);
		else
			localStorage.setItem(key, JSON.stringify(value));
	}
	catch {
		// It is blocked, so there is nothing to do about it
	}
};

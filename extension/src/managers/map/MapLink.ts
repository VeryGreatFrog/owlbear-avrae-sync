/* The link between this browser and a channel, which lets it post pictures of the map there */
import type { MapDistances } from "./MapImage";
import { getPluginId, isPlainObject } from "../../helper";

/** What this browser remembers about sharing the map in a channel */
export interface SavedLink {
	/** Allows this browser to post in the channel, so it is never saved in the room, where players could read it */
	token: string;
	/** Whether the map is shared at all */
	isOn: boolean;
	/** Whether a picture is posted at every turn and after tokens move, instead of only when someone asks for it in Discord */
	isAutomatic: boolean;
	/** Whether to add a second picture of the tokens when they are small on the map */
	hasCloseUp: boolean;
	/** The turn of the last picture, so that reopening the room does not post it again */
	lastTurn: string;
	/** Where the tokens were in the last picture, so that only moves which players can see post a new one */
	lastPositions: string;
}

export const emptyLink: SavedLink = { token: "", isOn: false, isAutomatic: true, hasCloseUp: true, lastTurn: "", lastPositions: "" };

const getStorageKey = (channelId: string) => getPluginId(`map/${channelId}`);

export const readLink = (channelId: string): SavedLink => {
	try {
		const saved: unknown = JSON.parse(localStorage.getItem(getStorageKey(channelId)) ?? "null");
		if (!isPlainObject(saved))
			return emptyLink;
		const readText = (value: unknown) => typeof value === "string" ? value : "";
		const readBoolean = (value: unknown, fallback: boolean) => typeof value === "boolean" ? value : fallback;
		return {
			token: readText(saved.token),
			isOn: readBoolean(saved.isOn, emptyLink.isOn),
			isAutomatic: readBoolean(saved.isAutomatic, emptyLink.isAutomatic),
			hasCloseUp: readBoolean(saved.hasCloseUp, emptyLink.hasCloseUp),
			lastTurn: readText(saved.lastTurn),
			lastPositions: readText(saved.lastPositions)
		};
	}
	catch {
		return emptyLink;
	}
};

/** Remember the link, or forget it when it has no token */
export const saveLink = (channelId: string, { token, isOn, isAutomatic, hasCloseUp, lastTurn, lastPositions }: SavedLink) => {
	try {
		const key = getStorageKey(channelId);
		if (token === "")
			localStorage.removeItem(key);
		else
			localStorage.setItem(key, JSON.stringify({ token, isOn, isAutomatic, hasCloseUp, lastTurn, lastPositions } satisfies SavedLink));
	}
	catch {
		// Some browsers block this inside Owlbear. The link then works until the room is closed.
	}
};

/** The address without anything extra, or an empty text when it is not that of a room */
export const parseRoomUrl = (value: unknown) => {
	const match = typeof value === "string" ? value.trim().match(/^https:\/\/www\.owlbear\.rodeo\/room\/[\w-]+\/[^/?#\s]+/) : null;
	return match?.[0] ?? "";
};

/** Why the server refused something, in words for the GM */
export const problems = {
	noCombat: "There is no active combat in this channel.",
	permissions: "The Initiative Leap bot may not post pictures in this channel. Use /map link there to see what is missing.",
	database: "The server can't reach its database right now. Try again in a few minutes.",
	unlinked: "This channel is no longer linked. Get a new code to link it again.",
	tooSoon: "A picture was just posted. Try again in a few seconds.",
	expired: "Someone asked for the map in Discord, but drawing it took too long."
};
/** What to tell the GM about an error of the server, or nothing when there is nothing useful to say */
export const describeRefusal = (error: unknown) => {
	const known: Record<string, string | undefined> = problems;
	return typeof error === "string" ? known[error] : undefined;
};

/** The object which the server answered with, or an empty one when it is something else, like the page of a proxy */
export const readAnswer = async (response: Response) => {
	const answer: unknown = await response.json().catch(() => undefined);
	return isPlainObject(answer) ? answer : {};
};

const serverProblem = "Something went wrong on the server. Try again later.";

/** Trade a code from Discord for the token of this browser, or get what is wrong */
export const requestLink = async (channelId: string, code: string): Promise<{ token: string } | { problem: string }> => {
	try {
		const response = await fetch("/api/map/link", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ code, channelId })
		});
		if (response.status === 429)
			return { problem: "Too many attempts. Wait a minute and try again." };
		// This says nothing about the code
		if (response.status >= 500)
			return { problem: response.status === 503 ? problems.database : serverProblem };
		const { token, error } = await readAnswer(response);
		if (error === "channel")
			return { problem: "This code is for another channel. Use /map link in the channel which is selected above." };
		if (error === undefined && token === undefined)
			return { problem: serverProblem };
		if (typeof token !== "string")
			return { problem: "This code is wrong or no longer works. Use /map link in Discord to get a new one." };
		return { token };
	}
	catch {
		return { problem: "Can't reach Initiative Leap. Try again later." };
	}
};

const authorize = (token: string) => ({ Authorization: `Bearer ${token}` });

/** Let the server forget the link */
export const deleteLink = async (channelId: string, token: string) => {
	await fetch(`/api/map/link/${channelId}`, { method: "DELETE", headers: authorize(token) })
		.catch(error => console.error("Could not remove the link on the server", error));
};

interface Upload {
	whole: Blob;
	closeUp?: Blob;
	distances?: MapDistances;
	/** The ID of the request from Discord which this answers, if any */
	requestId?: string;
}

/** Send pictures to the server, which posts them in Discord */
export const uploadPictures = async (channelId: string, token: string, { whole, closeUp, distances, requestId }: Upload) => {
	const body = new FormData();
	body.append("whole", whole);
	if (closeUp !== undefined)
		body.append("closeUp", closeUp);
	if (distances !== undefined)
		body.append("distances", JSON.stringify(distances));
	if (requestId !== undefined)
		body.append("requestId", requestId);
	return fetch(`/api/map/picture/${channelId}`, { method: "POST", headers: authorize(token), body });
};

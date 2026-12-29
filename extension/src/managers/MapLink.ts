import type { MapDistances } from "./MapImage";
import { getPluginId, isPlainObject } from "../helper";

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
		return isPlainObject(saved) ? { ...emptyLink, ...saved } : emptyLink;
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
	return fetch(`/api/map/picture/${channelId}`, { method: "POST", headers: { Authorization: `Bearer ${token}` }, body });
};

import type { MapMode } from "../app/mapTabs.js";
import { createHash, randomBytes, randomInt } from "node:crypto";
import { collections } from "./database.js";

/** Lets one browser post map pictures in one channel */
export interface MapLink {
	channelId: string;
	/** The Discord user who made the link */
	userId: string;
	/** Only the hash is saved, so that the database does not give access to the channels */
	tokenHash: string;
	createdAt: number;
	/** What the GM chose in that browser. Not set until it was open once. */
	mode?: MapMode;
}

/** What the bot shows in a channel now */
export interface MapPicture {
	channelId: string;
	/** The message with the picture */
	messageId?: string;
	/** The message which says why there is no new picture. It is removed at the next picture. */
	noticeId?: string;
	/** The combat in which was said that no tab is open, by the ID of its initiative message */
	noticeCombatId?: string;
}

// Without characters which look alike
const codeCharacters = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const codeLength = 8;
export const codeMinutes = 10;

// Codes are short-lived, so they do not have to survive a restart
const codes = new Map<string, { channelId: string; userId: string; expiresAt: number }>();

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

/** Make a code which links one browser to this channel, once */
export const createCode = (channelId: string, userId: string) => {
	for (const [code, { userId: owner, expiresAt }] of codes) {
		if (expiresAt < Date.now() || owner === userId)
			codes.delete(code);
	}
	const code = Array.from({ length: codeLength }, () => codeCharacters[randomInt(codeCharacters.length)]).join("");
	codes.set(code, { channelId, userId, expiresAt: Date.now() + codeMinutes * 60_000 });
	return code;
};

/** Trade a code for the token which is needed to post pictures. A code for another channel stays valid. */
export const redeemCode = async (input: string, channelId: string): Promise<{ token: string } | { error: "unknown" | "channel" }> => {
	const code = input.toUpperCase().replace(/[^A-Z0-9]/g, "");
	const entry = codes.get(code);
	if (!entry || entry.expiresAt < Date.now())
		return { error: "unknown" };
	if (entry.channelId !== channelId)
		return { error: "channel" };
	codes.delete(code);

	const token = randomBytes(32).toString("base64url");
	await collections.mapLinks?.insertOne({ channelId, userId: entry.userId, tokenHash: hash(token), createdAt: Date.now() });
	return { token };
};

export const isLinked = async (channelId: string, token: string) =>
	token !== "" && Boolean(await collections.mapLinks?.findOne({ channelId, tokenHash: hash(token) }));

export const setMode = async (channelId: string, token: string, mode: MapMode) => {
	await collections.mapLinks?.updateOne({ channelId, tokenHash: hash(token) }, { $set: { mode } });
};

/** What was chosen in every browser which is linked to a channel */
export const getModes = async (channelId: string) =>
	(await collections.mapLinks?.find({ channelId }).toArray() ?? []).map(({ mode }) => mode);

export const removeLink = async (channelId: string, token: string) => {
	await collections.mapLinks?.deleteOne({ channelId, tokenHash: hash(token) });
};

/** Remove the links to a channel, or only those of one user. Returns how many there were. */
export const removeLinks = async (channelId: string, userId?: string) => {
	for (const [code, entry] of codes) {
		if (entry.channelId === channelId && (userId === undefined || entry.userId === userId))
			codes.delete(code);
	}
	const result = await collections.mapLinks?.deleteMany({ channelId, ...userId === undefined ? {} : { userId } });
	return result?.deletedCount ?? 0;
};

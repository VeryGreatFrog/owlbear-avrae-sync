import { createHash, randomBytes, randomInt } from "node:crypto";
import { collections } from "./database.js";
// Without characters which look alike
const codeCharacters = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const codeLength = 8;
export const codeMinutes = 10;
// Codes are short-lived, so they do not have to survive a restart
const codes = new Map();
const hash = (token) => createHash("sha256").update(token).digest("hex");
/** Make a code which links one browser to this channel, once */
export const createCode = (channelId, userId) => {
    for (const [code, { userId: owner, expiresAt }] of codes) {
        if (expiresAt < Date.now() || owner === userId)
            codes.delete(code);
    }
    const code = Array.from({ length: codeLength }, () => codeCharacters[randomInt(codeCharacters.length)]).join("");
    codes.set(code, { channelId, userId, expiresAt: Date.now() + codeMinutes * 60_000 });
    return code;
};
/** Trade a code for the token which is needed to post pictures. A code for another channel stays valid. */
export const redeemCode = async (input, channelId) => {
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
export const isLinked = async (channelId, token) => token !== "" && Boolean(await collections.mapLinks?.findOne({ channelId, tokenHash: hash(token) }));
export const setMode = async (channelId, token, mode) => {
    await collections.mapLinks?.updateOne({ channelId, tokenHash: hash(token) }, { $set: { mode } });
};
/** What was chosen in every browser which is linked to a channel */
export const getModes = async (channelId) => (await collections.mapLinks?.find({ channelId }).toArray() ?? []).map(({ mode }) => mode);
export const removeLink = async (channelId, token) => {
    await collections.mapLinks?.deleteOne({ channelId, tokenHash: hash(token) });
};
/** Remove the links to a channel, or only those of one user. Returns how many there were. */
export const removeLinks = async (channelId, userId) => {
    for (const [code, entry] of codes) {
        if (entry.channelId === channelId && (userId === undefined || entry.userId === userId))
            codes.delete(code);
    }
    const result = await collections.mapLinks?.deleteMany({ channelId, ...userId === undefined ? {} : { userId } });
    return result?.deletedCount ?? 0;
};

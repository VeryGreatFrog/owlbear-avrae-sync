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
/** Make the address of an Owlbear room again from its parts. The bot posts it in Discord, so it can't lead to anything else. */
const parseRoomUrl = (value) => {
    const [, id, name = ""] = (typeof value === "string" && value.length <= 500 && value.match(/^https:\/\/www\.owlbear\.rodeo\/room\/([\w-]+)\/([^/?#]+)$/)) || [];
    if (id === undefined)
        return undefined;
    try {
        return `https://www.owlbear.rodeo/room/${id}/${encodeURIComponent(decodeURIComponent(name)).replace(/[()*']/g, character => `%${character.charCodeAt(0).toString(16)}`)}`;
    }
    catch {
        return undefined;
    }
};
/** Remember what a tab said about itself */
export const saveTab = async (channelId, token, mode, input) => {
    const roomUrl = parseRoomUrl(input);
    await collections.mapLinks?.updateOne({ channelId, tokenHash: hash(token) }, {
        $set: { mode, seenAt: Date.now(), ...roomUrl === undefined ? {} : { roomUrl } },
        ...roomUrl === undefined ? { $unset: { roomUrl: "" } } : {}
    });
};
/** A link to the Owlbear room of a channel, or nothing when it is not known. With a token, that of the browser it belongs to. */
export const getRoomUrl = async (channelId, token) => {
    const link = await collections.mapLinks?.findOne({ channelId, roomUrl: { $exists: true }, ...token === undefined ? { mode: { $ne: "off" } } : { tokenHash: hash(token) } }, { sort: { seenAt: -1 } });
    return link?.roomUrl;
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

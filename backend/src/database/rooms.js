import { createHash } from "node:crypto";
import { collections } from "./database.js";
const dayMs = 24 * 60 * 60 * 1000;
export const hashRoom = (roomId) => createHash("sha256").update(roomId).digest("hex");
export const saveRoom = async (roomHash, guildId, channelId) => {
    const now = new Date();
    await collections.rooms?.updateOne({ roomHash }, { $set: { guildId, channelId, lastSeenAt: now }, $setOnInsert: { firstSeenAt: now } }, { upsert: true });
};
/** Remember that these rooms are, or were, open until now */
export const touchRooms = async (roomHashes) => {
    await collections.rooms?.updateMany({ roomHash: { $in: roomHashes } }, { $set: { lastSeenAt: new Date() } });
};
const seenInDays = (days) => ({ lastSeenAt: { $gte: new Date(Date.now() - days * dayMs) } });
/** How many rooms were open lately */
export const countRooms = async () => {
    const count = async (filter) => await collections.rooms?.countDocuments(filter) ?? 0;
    const [lastDay, lastWeek, lastMonth, lastYear, connected] = await Promise.all([
        count(seenInDays(1)),
        count(seenInDays(7)),
        count(seenInDays(30)),
        count({}),
        count({ ...seenInDays(30), channelId: { $ne: "" } })
    ]);
    return { lastDay, lastWeek, lastMonth, lastYear, connected };
};
/** How many rooms of the last 30 days are connected to each Discord server, by its ID */
export const countRoomsByGuild = async () => {
    const counts = await collections.rooms?.aggregate([
        { $match: { ...seenInDays(30), guildId: { $ne: "" } } },
        { $group: { _id: "$guildId", count: { $sum: 1 } } }
    ]).toArray() ?? [];
    return new Map(counts.map(({ _id, count }) => [_id, count]));
};

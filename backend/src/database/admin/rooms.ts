import type { AdminRooms, Feature } from "../../contract.js";
/* Counts the Owlbear rooms with the extension. Owlbear does not tell who installed it, so only rooms which were opened are known. */
import { dayMs } from "../../helper.js";
import { collections } from "../database.js";

export interface Room {
	/** A hash, as the ID itself is part of the address with which anyone can open the room */
	roomHash: string;
	/** What the room is connected to, or empty */
	guildId: string;
	channelId: string;
	firstSeenAt: Date;
	/** The database removes a room some time after this, see prepare.ts */
	lastSeenAt: Date;
	/** When each feature was used last */
	usedAt?: Partial<Record<Feature, Date>>;
}

// As an object, so that the type check notices when one is missing
const features: Record<Feature, true> = { map: true, movement: true, placeTokens: true, deleteDead: true, copyTargets: true, nameLinks: true, showTurn: true };

export const isFeature = (value: unknown): value is Feature => typeof value === "string" && Object.hasOwn(features, value);

export const saveRoom = async (roomHash: string, guildId: string, channelId: string) => {
	const now = new Date();
	await collections.rooms?.updateOne({ roomHash }, { $set: { guildId, channelId, lastSeenAt: now }, $setOnInsert: { firstSeenAt: now } }, { upsert: true });
};

/** Remember that these rooms are, or were, open until now */
export const touchRooms = async (roomHashes: string[]) => {
	await collections.rooms?.updateMany({ roomHash: { $in: roomHashes } }, { $set: { lastSeenAt: new Date() } });
};

/** Remember that a feature was used in a room */
export const saveUse = async (roomHash: string, feature: Feature) => {
	await collections.rooms?.updateOne({ roomHash }, { $set: { [`usedAt.${feature}`]: new Date() } });
};

const getDaysAgo = (days: number) => new Date(Date.now() - days * dayMs);

const seenInDays = (days: number) => ({ lastSeenAt: { $gte: getDaysAgo(days) } });

/** How many rooms were open lately */
export const countRooms = async (): Promise<Omit<AdminRooms, "openNow">> => {
	const count = async (filter: object) => await collections.rooms?.countDocuments(filter) ?? 0;
	const [lastDay, lastWeek, lastMonth, lastYear, connected] = await Promise.all([
		count(seenInDays(1)),
		count(seenInDays(7)),
		count(seenInDays(30)),
		count({}),
		count({ ...seenInDays(30), channelId: { $ne: "" } })
	]);
	return { lastDay, lastWeek, lastMonth, lastYear, connected };
};

/** In how many rooms each feature was used in the last 30 days */
export const countUses = async () => {
	const since = getDaysAgo(30);
	const counts = await Promise.all(Object.keys(features).map(async feature =>
		[feature, await collections.rooms?.countDocuments({ [`usedAt.${feature}`]: { $gte: since } }) ?? 0] as const));
	return Object.fromEntries(counts) as Record<Feature, number>;
};

/** How many rooms of the last 30 days are connected to each Discord server, by its ID */
export const countRoomsByGuild = async () => {
	const counts = await collections.rooms?.aggregate<{ _id: string; count: number }>([
		{ $match: { ...seenInDays(30), guildId: { $ne: "" } } },
		{ $group: { _id: "$guildId", count: { $sum: 1 } } }
	]).toArray() ?? [];
	return new Map(counts.map(({ _id, count }) => [_id, count]));
};

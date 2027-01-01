/* Remembers how many servers and rooms there were on each day, and when servers added or removed the bot */
import { dayMs } from "../../helper.js";
import { collections } from "../database.js";
const shownDays = 90;
const shownChanges = 20;
const getToday = () => {
    const now = new Date();
    now.setUTCHours(0, 0, 0, 0);
    return now;
};
/** Save the numbers of today, which can be done again at any time. The open rooms have to be up to date. */
export const saveDay = async (servers) => {
    const day = getToday();
    const rooms = await collections.rooms?.countDocuments({ lastSeenAt: { $gte: day } }) ?? 0;
    await collections.days?.updateOne({ day }, { $max: { rooms }, ...servers === undefined ? {} : { $set: { servers } } }, { upsert: true });
};
/** Compare the servers with the ones from before, as the bot can also be added or removed while it is not running */
export const saveServers = async (guilds) => {
    const known = await collections.servers?.find({ removedAt: { $exists: false } }).toArray() ?? [];
    const knownIds = new Set(known.map(({ guildId }) => guildId));
    const currentIds = new Set(guilds.map(({ id }) => id));
    // Without a name, Discord did not send the server yet
    const added = guilds.filter(({ id, name }) => !knownIds.has(id) && name);
    const removed = known.filter(({ guildId }) => !currentIds.has(guildId));
    if (added.length > 0)
        await collections.servers?.insertMany(added.map(({ id, name, joinedTimestamp }) => ({ guildId: id, name, addedAt: new Date(joinedTimestamp ?? Date.now()) })));
    if (removed.length > 0)
        await collections.servers?.updateMany({ _id: { $in: removed.map(({ _id }) => _id) } }, { $set: { removedAt: new Date() } });
};
/** The last days which were saved, with the oldest first */
export const getDays = async () => {
    const since = new Date(getToday().getTime() - (shownDays - 1) * dayMs);
    const days = await collections.days?.find({ day: { $gte: since } }, { sort: { day: 1 } }).toArray() ?? [];
    return days.map(({ day, servers, rooms }) => ({ day: day.getTime(), servers, rooms }));
};
/** The servers which added or removed the bot last, with the latest first */
export const getServerChanges = async () => {
    const [added, removed] = await Promise.all([
        collections.servers?.find({}, { sort: { addedAt: -1 }, limit: shownChanges }).toArray(),
        collections.servers?.find({ removedAt: { $exists: true } }, { sort: { removedAt: -1 }, limit: shownChanges }).toArray()
    ]);
    return [
        ...added?.map(({ name, addedAt }) => ({ name, isAdded: true, at: addedAt.getTime() })) ?? [],
        ...removed?.map(({ name, removedAt }) => ({ name, isAdded: false, at: removedAt?.getTime() ?? 0 })) ?? []
    ].sort((a, b) => b.at - a.at).slice(0, shownChanges);
};

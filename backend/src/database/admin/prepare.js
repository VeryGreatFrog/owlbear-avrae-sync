import { collections } from "../database.js";
// How long to keep what is only for the admin page
const problemDays = 30;
const roomDays = 365;
const removedServerDays = 365;
const daySeconds = 24 * 60 * 60;
/** Let the database remove what is old by itself, and keep one entry per room and problem */
export const prepareAdminData = async () => {
    try {
        await collections.problems?.createIndex({ key: 1 }, { unique: true });
        await collections.problems?.createIndex({ lastAt: 1 }, { expireAfterSeconds: problemDays * daySeconds });
        await collections.rooms?.createIndex({ roomHash: 1 }, { unique: true });
        await collections.rooms?.createIndex({ lastSeenAt: 1 }, { expireAfterSeconds: roomDays * daySeconds });
        await collections.days?.createIndex({ day: 1 }, { unique: true });
        // Servers which still have the bot have no such date, so they stay
        await collections.servers?.createIndex({ removedAt: 1 }, { expireAfterSeconds: removedServerDays * daySeconds });
    }
    catch (error) {
        console.error("Could not prepare the database for the admin page: ", error);
    }
};

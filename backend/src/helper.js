import { createHash } from "node:crypto";
export const dayMs = 24 * 60 * 60 * 1000;
/** Whether this is an object of which the properties can be read, to look into data from outside */
export const isRecord = (value) => typeof value === "object" && value !== null;
/** Make a function which runs tasks one at a time, in the order they came in. When one fails, the next ones still run. */
export const createQueue = () => {
    let last = Promise.resolve();
    return async (task) => {
        const result = last.then(task);
        last = result.catch(() => { });
        return result;
    };
};
/** Make something unreadable, but always in the same way, so that it can still be compared */
export const hash = (text) => createHash("sha256").update(text).digest("hex");
/** Whether something in Discord, like a message, was made after another one. Their IDs count up. */
export const isNewer = (id, otherId) => BigInt(id) > BigInt(otherId);

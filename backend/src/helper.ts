import { createHash } from "node:crypto";

export const dayMs = 24 * 60 * 60 * 1000;

/** Whether this is an object of which the properties can be read, to look into data from outside */
export const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

/** Make a function which runs tasks one at a time, in the order they came in. When one fails, the next ones still run. */
export const createQueue = () => {
	let last: Promise<unknown> = Promise.resolve();
	return async <T>(task: () => Promise<T>) => {
		const result = last.then(task);
		last = result.catch(() => {});
		return result;
	};
};

/** Make something unreadable, but always in the same way, so that it can still be compared */
export const hash = (text: string) => createHash("sha256").update(text).digest("hex");

/** Whether something in Discord, like a message, was made after another one. Their IDs count up. */
export const isNewer = (id: string, otherId: string) => BigInt(id) > BigInt(otherId);

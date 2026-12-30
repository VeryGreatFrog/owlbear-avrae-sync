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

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

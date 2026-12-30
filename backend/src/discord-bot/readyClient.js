let readyClient;
let resolveReady;
/** Resolves once the bot is logged in */
export const ready = new Promise((resolve) => {
    resolveReady = resolve;
});
/** The client, or nothing until the bot is logged in */
export const getReadyClient = () => readyClient;
export const setReadyClient = (client) => {
    readyClient = client;
    resolveReady();
};

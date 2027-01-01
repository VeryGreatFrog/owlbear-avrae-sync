/* Logs what nothing else caught, instead of stopping the backend. This has to be loaded before everything else. */
process.on("unhandledRejection", (err, origin) => {
    console.error("critical", "Unhandled rejection: ", err, origin);
});
process.on("uncaughtException", (err, origin) => {
    console.error("critical", "Uncaught exception: ", err, origin);
});
export {};

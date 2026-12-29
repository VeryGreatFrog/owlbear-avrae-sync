import { app } from "../app/app.js";
import { broadcastInit } from "../app/socket.js";
import { collections, trackedMessageCache } from "./database.js";
import { readInitiative, toResponse } from "./initiative.js";
export async function insertInit(channelId, channelName, categoryName, messageId, guildId, newContent) {
    const data = { channelId, content: newContent, messageId, channelName, categoryName, guildId, lastUpdated: Date.now(), addedBy: "inserter", state: readInitiative(newContent) };
    console.log("channel name", channelName);
    let result;
    try {
        if (!data.channelId)
            return null;
        console.log("database", "Adding new initiative to collection");
        await collections.activeInits?.insertOne(data);
        trackedMessageCache.add(data.messageId);
        broadcastInit(channelId);
        return result;
    }
    catch (err) {
        console.log("critical", err);
        return null;
    }
}
// Updates build on the state before them, so they have to run one at a time
let updateQueue = Promise.resolve();
export async function updateInit(channelId, content) {
    updateQueue = updateQueue.then(async () => {
        const current = await collections.activeInits?.findOne({ channelId });
        const state = readInitiative(content, current ? getState(current) : undefined);
        await collections.activeInits?.updateMany({ channelId }, { $set: { content, state, addedBy: "updater" } });
        broadcastInit(channelId);
    }).catch(error => console.log("Could not update the initiative: ", error));
    return updateQueue;
}
/** Initiatives which were saved before the state was tracked only have their message */
const getState = ({ content, state }) => state ?? readInitiative(content);
// @ts-expect-error Shut up
app.get("/api/getInit/:id", async (req, res) => {
    try {
        const data = await collections.activeInits?.findOne({ channelId: req.params.id, channelName: { $ne: "" } });
        if (!data)
            return res.json({ error: "No initiative for that channel found" });
        return res.json(toResponse(getState(data)));
    }
    catch (e) {
        console.log(e);
        return res.status(500).json({ error: "Unknown server error occured, please try again." });
    }
});

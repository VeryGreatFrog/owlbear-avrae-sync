import { randomUUID } from "node:crypto";
import { MessageFlags } from "discord.js";
import { getActiveTurn } from "../database/combats.js";
import { getModes } from "../database/mapLinks.js";
import { describeFailure, describeLinks, describeTurn, findObstacle } from "./mapMessages.js";
import { isTooSoon, replaceNotice } from "./mapPosts.js";
import { getTabs } from "./mapTabs.js";
// How long a tab gets to draw the map when someone asks for it
const requestTimeoutMs = 20_000;
// The channels in which someone is waiting for a picture
const waitingChannels = new Set();
/** The pictures which tabs were asked for, by request ID */
export const requests = new Map();
/** Ask one tab for a picture, which it uploads with the ID of the request */
const askTab = async (tab, request) => {
    const requestId = randomUUID();
    const { channelId } = request;
    requests.set(requestId, request);
    let outcome = "failed";
    try {
        // It answers once it is done, and the upload itself tells whether that worked
        await tab.timeout(requestTimeoutMs).emitWithAck("drawMap", { channelId, requestId });
    }
    catch {
        outcome = "timeout";
    }
    requests.delete(requestId);
    return await request.result ? "posted" : outcome;
};
/** Try every open tab until one of them has shared the map */
const askTabs = async (interaction) => {
    const { channelId } = interaction;
    let outcome = "closed";
    for (const tab of getTabs(channelId)) {
        outcome = await askTab(tab, { channelId, interaction });
        if (outcome === "posted")
            break;
    }
    return outcome;
};
/** Answer a command with the map as it is now, or with why that is not possible */
export const showMap = async (interaction) => {
    const { channelId, client } = interaction;
    const [turn, modes] = await Promise.all([getActiveTurn(channelId), getModes(channelId)]);
    const refuse = async (content) => {
        await interaction.reply({ content, flags: MessageFlags.Ephemeral });
    };
    const obstacle = findObstacle(turn, modes);
    if (!turn || obstacle !== "")
        return refuse(obstacle);
    if (waitingChannels.has(channelId) || isTooSoon(channelId))
        return refuse("Someone else just asked for the map, or it was just posted. It is in this channel in a moment.");
    waitingChannels.add(channelId);
    try {
        await interaction.deferReply();
        const outcome = await askTabs(interaction);
        if (outcome === "posted")
            return;
        const notice = await interaction.editReply({
            content: [describeTurn(turn), describeFailure(outcome), ...await describeLinks(channelId, turn)].join("\n"),
            allowedMentions: { parse: [] }
        });
        await replaceNotice(client, channelId, notice.id, outcome === "closed" ? turn.messageId : undefined);
    }
    finally {
        waitingChannels.delete(channelId);
    }
};

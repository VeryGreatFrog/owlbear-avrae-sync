import { DiscordAPIError, escapeMarkdown, MediaGalleryBuilder, MessageFlags, RESTJSONErrorCodes, TextDisplayBuilder } from "discord.js";
import express from "express";
import { rateLimit } from "express-rate-limit";
import { getActiveTurn } from "../database/api.js";
import { collections } from "../database/database.js";
import { isLinked, redeemCode, removeLink } from "../database/mapLinks.js";
import { app } from "./app.js";
// Discord allows 20 MB, but a picture which loads on a phone is much smaller
const maxUploadSize = "12mb";
// Two GMs can have the same room open, and both send a picture for the same turn
const minIntervalMs = 3000;
const maxNameLength = 100;
// How many tokens are listed with their distance, and how long that list can be
const maxDistances = 10;
const maxDistancesLength = 1200;
// When a picture was last accepted, by channel ID
const lastPictures = new Map();
const getToken = (req) => req.get("Authorization")?.match(/^Bearer (.+)$/)?.[1] ?? "";
const isJpeg = (data) => Buffer.isBuffer(data) && data.length > 3 && data[0] === 0xFF && data[1] === 0xD8 && data[2] === 0xFF;
const isText = (value) => typeof value === "string" && value.length <= maxNameLength;
/** Read the distances, which come from the tokens in the room. Anything unexpected is left out. */
const parseDistances = (value) => {
    if (typeof value !== "string")
        return undefined;
    const data = JSON.parse(value);
    if (!isText(data?.from) || !Array.isArray(data.to))
        return undefined;
    return { from: data.from, to: data.to.filter((entry) => isText(entry?.name) && isText(entry.distance)) };
};
/** Read the whole map, the optional close-up and the optional distances. Nothing when one of them is not what it should be. */
const readUpload = async (req) => {
    try {
        const form = await new Response(req.body, { headers: { "Content-Type": req.get("Content-Type") ?? "" } }).formData();
        const pictures = await Promise.all(["whole", "closeUp"].filter(name => form.has(name)).map(async (name) => {
            const file = form.get(name);
            return file instanceof Blob ? Buffer.from(await file.arrayBuffer()) : undefined;
        }));
        const jpegs = pictures.filter(isJpeg);
        return form.has("whole") && jpegs.length === pictures.length ? { pictures: jpegs, distances: parseDistances(form.get("distances")) } : undefined;
    }
    catch {
        return undefined;
    }
};
const describeTurn = ({ round, names }) => {
    const parts = [
        ...round > 0 ? [`**Round ${round}**`] : [],
        ...names.length === 1 ? [`${escapeMarkdown(names[0])}'s turn`] : []
    ];
    return parts.join(" · ") || "The map";
};
/** Names come from the room, so they should not change how the message looks */
const toPlain = (text) => escapeMarkdown(text.replace(/\s+/g, " ").trim(), { maskedLink: true });
/** A list of the nearest tokens, as a message can not be longer than 2000 characters. The picture has the distances of all of them. */
const describeDistances = ({ from, to }) => {
    const parts = [];
    for (const { name, distance } of to) {
        const part = `- **${toPlain(distance)}** ${toPlain(name)}`;
        if (parts.length === maxDistances || [...parts, part].join("\n").length > maxDistancesLength)
            break;
        parts.push(part);
    }
    if (parts.length === 0)
        return [];
    const left = to.length - parts.length;
    return [
        `Distance from ${toPlain(from) || "the current turn"}:`,
        ...parts,
        ...left > 0 ? [`- and ${left} more`] : []
    ];
};
const buildMessage = ([whole, closeUp], text) => {
    const files = [{ attachment: whole, name: "map.jpg", description: "The Owlbear map as the players see it" }];
    const allowedMentions = { parse: [] };
    if (closeUp === undefined)
        return { content: text, files, allowedMentions, flags: MessageFlags.SuppressNotifications };
    files.push({ attachment: closeUp, name: "close-up.jpg", description: "A close-up of the tokens on the map" });
    return {
        // Discord puts two normal attachments next to each other, which makes both small on a phone. Separate galleries are below each other.
        components: [
            new TextDisplayBuilder().setContent(text),
            ...files.map(({ name, description }) => new MediaGalleryBuilder().addItems({ media: { url: `attachment://${name}` }, description }))
        ],
        files,
        allowedMentions,
        flags: [MessageFlags.SuppressNotifications, MessageFlags.IsComponentsV2]
    };
};
/** Post the pictures and remove the ones before them. Editing would leave it far up in the channel, and Discord limits edits of older messages. */
const postPictures = async (client, channelId, pictures, text) => {
    const channel = await client.channels.fetch(channelId);
    if (!channel?.isSendable())
        throw new Error(`Channel ${channelId} can not be posted in`);
    const message = await channel.send(buildMessage(pictures, text));
    const previous = await collections.mapPictures?.findOneAndUpdate({ channelId }, { $set: { messageId: message.id } }, { upsert: true });
    if (previous) {
        // It may have been deleted by someone else
        await channel.messages.delete(previous.messageId).catch(error => console.log("Could not remove the previous map picture: ", error.message));
    }
};
/** Has to be called after the middleware is loaded, as these routes need the body and the rate limits */
export const initMapPictures = (client) => {
    app.post("/api/map/link", rateLimit({ windowMs: 60_000, max: 10 }), async (req, res) => {
        const { code, channelId } = req.body ?? {};
        if (typeof code !== "string" || typeof channelId !== "string") {
            res.status(400).json({ error: "invalid" });
            return;
        }
        const result = await redeemCode(code, channelId);
        res.status("error" in result ? 404 : 200).json(result);
    });
    app.delete("/api/map/link/:channelId", async (req, res) => {
        await removeLink(req.params.channelId, getToken(req));
        res.status(204).end();
    });
    app.post("/api/map/picture/:channelId", 
    // Check this before the picture is read
    async (req, res, next) => {
        if (await isLinked(req.params.channelId, getToken(req)))
            next();
        else
            res.status(401).json({ error: "unlinked" });
    }, express.raw({ type: "multipart/form-data", limit: maxUploadSize }), async (req, res) => {
        const { channelId } = req.params;
        const upload = Buffer.isBuffer(req.body) ? await readUpload(req) : undefined;
        if (!upload) {
            res.status(400).json({ error: "invalid" });
            return;
        }
        const turn = await getActiveTurn(channelId);
        if (!turn) {
            res.status(409).json({ error: "noCombat" });
            return;
        }
        if (Date.now() - (lastPictures.get(channelId) ?? 0) < minIntervalMs) {
            res.status(429).json({ error: "tooSoon" });
            return;
        }
        lastPictures.set(channelId, Date.now());
        try {
            const { pictures, distances } = upload;
            const lines = [describeTurn(turn), ...distances ? describeDistances(distances) : []];
            await postPictures(client, channelId, pictures, lines.join("\n"));
            res.status(204).end();
        }
        catch (error) {
            console.log("Could not post the map picture: ", error);
            const isForbidden = error instanceof DiscordAPIError
                && (error.code === RESTJSONErrorCodes.MissingPermissions || error.code === RESTJSONErrorCodes.MissingAccess);
            res.status(isForbidden ? 403 : 502).json({ error: isForbidden ? "permissions" : "discord" });
        }
    });
};

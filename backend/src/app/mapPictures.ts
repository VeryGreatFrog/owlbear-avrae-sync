import type { Client } from "discord.js";
import type { Request } from "express";
import type { PictureRequest } from "./mapCommands.js";
import type { Turn } from "./mapMessages.js";
import type { Pictures } from "./mapUpload.js";
import { Buffer } from "node:buffer";
import { DiscordAPIError, MessageFlags, RESTJSONErrorCodes } from "discord.js";
import express from "express";
import { rateLimit } from "express-rate-limit";
import { getActiveTurn, onTurn } from "../database/combats.js";
import { collections } from "../database/database.js";
import { getModes, isLinked, redeemCode, removeLink } from "../database/mapLinks.js";
import { createQueue, isRecord } from "../helper.js";
import { app } from "./app.js";
import { requests } from "./mapCommands.js";
import { buildMessage, describeDistances, describeLinks, describeTurn, noTab, toPlain } from "./mapMessages.js";
import { fetchChannel, isTooSoon, lastPictures, postPictures, replaceNotice, replacePicture } from "./mapPosts.js";
import { getTabs } from "./mapTabs.js";
import { readUpload } from "./mapUpload.js";

// Discord allows 20 MB, but a picture which loads on a phone is much smaller
const maxUploadSize = "12mb";
// How long to wait for the picture of a turn before saying that no tab is open. A tab needs a moment to connect again.
const noticeDelayMs = 10_000;

const getToken = (req: Request) => req.get("Authorization")?.match(/^Bearer (.+)$/)?.[1] ?? "";

/** Say once per combat that the map could not be posted, when no open tab did so after a turn */
const checkTurn = async (client: Client, channelId: string, turnMs: number) => {
	if (getTabs(channelId).length > 0 || (lastPictures.get(channelId) ?? 0) >= turnMs || !(await getModes(channelId)).includes("automatic"))
		return;
	const turn = await getActiveTurn(channelId);
	const shown = await collections.mapPictures?.findOne({ channelId });
	if (!turn || turn.names.length === 0 || shown?.noticeCombatId === turn.messageId)
		return;

	const channel = await fetchChannel(client, channelId);
	const message = await channel.send({
		content: [
			describeTurn(turn),
			`⚠️ **I tried to post the map, but nobody who can share it had the Owlbear tab open.** ${noTab}`,
			`The map is posted again once it is open.${shown?.messageId === undefined ? "" : " The last picture above is out of date."}`,
			...await describeLinks(channelId)
		].join("\n"),
		allowedMentions: { parse: [] },
		flags: MessageFlags.SuppressNotifications
	});
	await replaceNotice(client, channelId, message.id, turn.messageId);
};

// Turns can follow each other quickly, so their checks have to wait for each other to say it only once
const checkQueue = createQueue();

const queueCheck = (client: Client, channelId: string) => {
	const turnMs = Date.now();
	setTimeout(() => {
		checkQueue(async () => checkTurn(client, channelId, turnMs))
			.catch(error => console.error("Could not check if the map was posted: ", error));
	}, noticeDelayMs);
};

/** Answer the command of someone who asked for the map. Returns whether Discord accepted it. */
const answerRequest = async ({ interaction, channelId, character }: PictureRequest, turn: Turn, token: string, pictures: Pictures, lines: string[]) => {
	try {
		const links = await describeLinks(channelId, turn, token);
		const { id } = await interaction.editReply(buildMessage(pictures, [...lines, ...links].join("\n")));
		if (character === undefined)
			await replacePicture(interaction.client, channelId, id);
		return true;
	}
	catch (error) {
		console.error("Could not answer with the map: ", error);
		return false;
	}
};

/** Everything a picture needs before it can be shown in Discord */
interface Post {
	channelId: string;
	token: string;
	turn: Turn;
	pictures: Pictures;
	/** The text above the picture, without the links */
	lines: string[];
}

/** Why a picture was refused, which the extension explains to the GM */
interface Refusal {
	status: number;
	error: "invalid" | "noCombat" | "expired" | "tooSoon" | "permissions" | "discord";
}

/** Answer the command which this picture was made for */
const handleRequested = async ({ channelId, token, turn, pictures, lines }: Post, requestId: unknown): Promise<Refusal | undefined> => {
	const request = typeof requestId === "string" ? requests.get(requestId) : undefined;
	if (request?.channelId !== channelId || request.result)
		return { status: 410, error: "expired" };

	const text = [...lines];
	// Nobody else sees a personal map, so it does not replace the one in the channel
	if (request.character === undefined)
		lastPictures.set(channelId, Date.now());
	else
		text.push(`-# Centered on ${toPlain(request.character)}, and only visible to you. For another one, use \`/map me\` with **character**.`);
	// Set this before waiting for anything, as the request can end at any moment
	request.result = answerRequest(request, turn, token, pictures, text);
	return await request.result ? undefined : { status: 502, error: "discord" };
};

/** Post a picture which nobody asked for in Discord, like after a turn */
const handleUnrequested = async (client: Client, { channelId, token, pictures, lines }: Post): Promise<Refusal | undefined> => {
	if (isTooSoon(channelId))
		return { status: 429, error: "tooSoon" };
	lastPictures.set(channelId, Date.now());

	try {
		await postPictures(client, channelId, pictures, [...lines, ...await describeLinks(channelId, undefined, token)].join("\n"));
		return undefined;
	}
	catch (error) {
		console.error("Could not post the map picture: ", error);
		const isForbidden = error instanceof DiscordAPIError
			&& (error.code === RESTJSONErrorCodes.MissingPermissions || error.code === RESTJSONErrorCodes.MissingAccess);
		return isForbidden ? { status: 403, error: "permissions" } : { status: 502, error: "discord" };
	}
};

const handlePicture = async (client: Client, req: Request<{ channelId: string }>): Promise<Refusal | undefined> => {
	const { channelId } = req.params;
	const upload = Buffer.isBuffer(req.body) ? await readUpload(req) : undefined;
	if (!upload)
		return { status: 400, error: "invalid" };
	const turn = await getActiveTurn(channelId);
	if (!turn)
		return { status: 409, error: "noCombat" };

	const { pictures, distances, requestId } = upload;
	const lines = [describeTurn(turn), ...distances ? describeDistances(distances) : []];
	const post: Post = { channelId, token: getToken(req), turn, pictures, lines };
	return requestId === null ? handleUnrequested(client, post) : handleRequested(post, requestId);
};

/** Has to be called after the middleware is loaded, as these routes need the body and the rate limits */
export const initMapPictures = (client: Client) => {
	onTurn(channelId => queueCheck(client, channelId));

	app.post("/api/map/link", rateLimit({ windowMs: 60_000, max: 10 }), async (req, res) => {
		const body: unknown = req.body;
		const { code, channelId } = isRecord(body) ? body : {};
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

	app.post(
		"/api/map/picture/:channelId",
		// Check this before the picture is read
		async (req, res, next) => {
			if (await isLinked(req.params.channelId, getToken(req)))
				next();
			else
				res.status(401).json({ error: "unlinked" });
		},
		express.raw({ type: "multipart/form-data", limit: maxUploadSize }),
		async (req, res) => {
			const refusal = await handlePicture(client, req);
			if (refusal)
				res.status(refusal.status).json({ error: refusal.error });
			else
				res.status(204).end();
		}
	);
};

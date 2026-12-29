import type { AutocompleteInteraction, ChatInputCommandInteraction, Client } from "discord.js";
import type { Request } from "express";
import type { Socket } from "socket.io";
import { randomUUID } from "node:crypto";
import { DiscordAPIError, escapeMarkdown, MediaGalleryBuilder, MessageFlags, RESTJSONErrorCodes, TextDisplayBuilder } from "discord.js";
import express from "express";
import { rateLimit } from "express-rate-limit";
import { getActiveTurn, onTurn } from "../database/api.js";
import { collections } from "../database/database.js";
import { findCharacter, normalizeName, saveCharacter } from "../database/mapCharacters.js";
import { getModes, isLinked, redeemCode, removeLink } from "../database/mapLinks.js";
import { app } from "./app.js";
import { getTabs } from "./mapTabs.js";

// Discord allows 20 MB, but a picture which loads on a phone is much smaller
const maxUploadSize = "12mb";
// Two GMs can have the same room open, and both send a picture for the same turn
const minIntervalMs = 3000;
// How long to wait for the picture of a turn before saying that no tab is open. A tab needs a moment to connect again.
const noticeDelayMs = 10_000;
// How long a tab gets to draw the map when someone asks for it
const requestTimeoutMs = 20_000;
const maxNameLength = 100;
// How many tokens are listed with their distance, and how long that list can be
const maxDistances = 10;
const maxDistancesLength = 1200;

// When a picture was last accepted, by channel ID
const lastPictures = new Map<string, number>();
// The channels in which someone is waiting for a picture, and "channel/user" for those who wait for a personal one
const waitingChannels = new Set<string>();

interface PictureRequest {
	channelId: string;
	interaction: ChatInputCommandInteraction<"cached">;
	/** The combatant to center the picture on, which is then only shown to who asked for it */
	character?: string;
	/** Set once the picture is received, with whether Discord accepted it */
	result?: Promise<boolean>;
}
// The pictures which tabs were asked for, by request ID
const requests = new Map<string, PictureRequest>();

const getToken = (req: Request) => req.get("Authorization")?.match(/^Bearer (.+)$/)?.[1] ?? "";

const isJpeg = (data: unknown): data is Buffer => Buffer.isBuffer(data) && data.length > 3 && data[0] === 0xFF && data[1] === 0xD8 && data[2] === 0xFF;

interface Distances {
	from: string;
	to: { name: string; distance: string }[];
}

const isText = (value: unknown): value is string => typeof value === "string" && value.length <= maxNameLength;

/** Read the distances, which come from the tokens in the room. Anything unexpected is left out. */
const parseDistances = (value: unknown): Distances | undefined => {
	if (typeof value !== "string")
		return undefined;
	const data = JSON.parse(value);
	if (!isText(data?.from) || !Array.isArray(data.to))
		return undefined;
	return { from: data.from, to: data.to.filter((entry: any) => isText(entry?.name) && isText(entry.distance)) };
};

/** Read the whole map, the optional close-up and the optional distances. Nothing when one of them is not what it should be. */
const readUpload = async (req: Request) => {
	try {
		const form = await new Response(req.body, { headers: { "Content-Type": req.get("Content-Type") ?? "" } }).formData();
		const pictures = await Promise.all(["whole", "closeUp"].filter(name => form.has(name)).map(async (name): Promise<Buffer | undefined> => {
			const file = form.get(name);
			return file instanceof Blob ? Buffer.from(await file.arrayBuffer()) : undefined;
		}));
		const jpegs = pictures.filter(isJpeg);
		return form.has("whole") && jpegs.length === pictures.length ? { pictures: jpegs, distances: parseDistances(form.get("distances")), requestId: form.get("requestId") } : undefined;
	}
	catch {
		return undefined;
	}
};

type Turn = NonNullable<Awaited<ReturnType<typeof getActiveTurn>>>;

const describeTurn = ({ round, names }: Turn) => {
	const parts = [
		...round > 0 ? [`**Round ${round}**`] : [],
		...names.length === 1 ? [`${escapeMarkdown(names[0])}'s turn`] : []
	];
	return parts.join(" · ") || "The map";
};

/** Names come from the room, so they should not change how the message looks */
const toPlain = (text: string) => escapeMarkdown(text.replace(/\s+/g, " ").trim(), { maskedLink: true });

/** A list of the nearest tokens, as a message can not be longer than 2000 characters. The picture has the distances of all of them. */
const describeDistances = ({ from, to }: Distances) => {
	const parts: string[] = [];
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

/** A link to the message of Avrae, which has the health and effects of everyone */
const linkInitiative = ({ guildId, messageId }: Turn, channelId: string) =>
	guildId === "" ? [] : [`[Show the initiative](https://discord.com/channels/${guildId}/${channelId}/${messageId})`];

const buildMessage = ([whole, closeUp]: Buffer[], text: string) => {
	const files = [{ attachment: whole, name: "map.jpg", description: "The Owlbear map as the players see it" }];
	const allowedMentions = { parse: [] };
	if (closeUp === undefined)
		return { content: text, files, allowedMentions };

	files.push({ attachment: closeUp, name: "close-up.jpg", description: "A close-up of the tokens on the map" });
	return {
		// Discord puts two normal attachments next to each other, which makes both small on a phone. Separate galleries are below each other.
		components: [
			new TextDisplayBuilder().setContent(text),
			...files.map(({ name, description }) => new MediaGalleryBuilder().addItems({ media: { url: `attachment://${name}` }, description }))
		],
		files,
		allowedMentions,
		flags: MessageFlags.IsComponentsV2 as const
	};
};

const fetchChannel = async (client: Client, channelId: string) => {
	const channel = await client.channels.fetch(channelId);
	if (!channel?.isSendable())
		throw new Error(`Channel ${channelId} can not be posted in`);
	return channel;
};

const removeMessages = async (client: Client, channelId: string, ids: (string | undefined)[]) => {
	const known = ids.filter(id => id !== undefined);
	if (known.length === 0)
		return;
	const channel = await fetchChannel(client, channelId);
	// They may have been deleted by someone else
	await Promise.all(known.map(async id => channel.messages.delete(id).catch(error => console.log("Could not remove a map message: ", error.message))));
};

/** Remember the message with the new picture, and remove the one before it and the notice that there was none */
const replacePicture = async (client: Client, channelId: string, messageId: string) => {
	const previous = await collections.mapPictures?.findOneAndUpdate(
		{ channelId },
		{ $set: { messageId }, $unset: { noticeId: "", noticeCombatId: "" } },
		{ upsert: true }
	);
	await removeMessages(client, channelId, [previous?.messageId, previous?.noticeId])
		.catch(error => console.log("Could not remove the previous map: ", error));
};

/** Remember a message which says why there is no picture, and remove the one before it. The last picture stays. */
const replaceNotice = async (client: Client, channelId: string, noticeId: string, noticeCombatId?: string) => {
	const previous = await collections.mapPictures?.findOneAndUpdate(
		{ channelId },
		{ $set: { noticeId, ...noticeCombatId === undefined ? {} : { noticeCombatId } } },
		{ upsert: true }
	);
	await removeMessages(client, channelId, [previous?.noticeId])
		.catch(error => console.log("Could not remove the previous notice: ", error));
};

/** Post the pictures and remove the ones before them. Editing would leave it far up in the channel, and Discord limits edits of older messages. */
const postPictures = async (client: Client, channelId: string, pictures: Buffer[], text: string) => {
	const channel = await fetchChannel(client, channelId);
	const built = buildMessage(pictures, text);
	const message = await channel.send({ ...built, flags: [MessageFlags.SuppressNotifications, ...built.flags === undefined ? [] : [built.flags]] });
	await replacePicture(client, channelId, message.id);
};

const noTab = "The GM has to open the room in the browser that is linked to this channel, with this channel selected in Initiative Leap.";

let checkQueue: Promise<void> = Promise.resolve();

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
			`The map is posted again once it is open.${shown?.messageId === undefined ? "" : " The last picture above is out of date."}`
		].join("\n"),
		allowedMentions: { parse: [] },
		flags: MessageFlags.SuppressNotifications
	});
	await replaceNotice(client, channelId, message.id, turn.messageId);
};

type Failure = "failed" | "timeout" | "closed" | "notVisible";

/** Ask one tab for a picture, which it uploads with the ID of the request */
const askTab = async (tab: Socket, request: PictureRequest): Promise<"posted" | Failure> => {
	const requestId = randomUUID();
	const { channelId, character } = request;
	requests.set(requestId, request);
	let outcome: Failure = "failed";
	try {
		const answer = await tab.timeout(requestTimeoutMs).emitWithAck("drawMap", { channelId, requestId, character });
		if (character !== undefined && answer === "notVisible")
			outcome = "notVisible";
	}
	catch {
		outcome = "timeout";
	}
	requests.delete(requestId);
	return await request.result ? "posted" : outcome;
};

/** Try every open tab until one of them has shared the map */
const askTabs = async (interaction: ChatInputCommandInteraction<"cached">, character?: string) => {
	const { channelId } = interaction;
	let outcome: "posted" | Failure = "closed";
	for (const tab of getTabs(channelId)) {
		outcome = await askTab(tab, { channelId, interaction, character });
		if (outcome === "posted")
			break;
	}
	return outcome;
};

const describeFailure = (outcome: Failure, command: string, character = "") => ({
	closed: `⚠️ **I tried to get the map, but nobody who can share it has the Owlbear tab open.** ${noTab} Then use \`${command}\` again.`,
	timeout: `⚠️ **I tried to get the map, but the open Owlbear tab did not answer.** The GM can bring that tab to the front. Then use \`${command}\` again.`,
	failed: "⚠️ **An Owlbear tab is open, but it could not share the map.** The GM can see why under **Map in Discord** in Initiative Leap.",
	// The same words for each reason, as a difference would tell that there is a hidden token
	notVisible: `⚠️ **I can't find ${toPlain(character)} on the part of the map that players can see.** The token needs the same name as in Avrae, or a link by the GM in Initiative Leap, and has to be visible to players and out of the fog. \`/map show\` has the whole map.`
})[outcome];

/** Why there can't be a map in a channel, whatever tab is open */
const findObstacle = (turn: Turn | undefined, modes: Awaited<ReturnType<typeof getModes>>) => {
	if (modes.length === 0)
		return "❌ No map is linked to this channel. The GM can set that up with `/map link`.";
	if (!turn)
		return "There is no active combat in this channel.";
	if (modes.every(mode => mode === "off"))
		return "The GM is not sharing the map now. They can start that under **Map in Discord** in Initiative Leap.";
	return "";
};

/** Suggest everyone in the initiative, whether they have a visible token or not */
export const suggestCharacters = async (interaction: AutocompleteInteraction) => {
	const combatants = (await getActiveTurn(interaction.channelId))?.combatants ?? [];
	const typed = normalizeName(interaction.options.getFocused());
	const names = [...combatants]
		.sort((a, b) => Number(b.isPlayer) - Number(a.isPlayer))
		.map(({ name }) => name)
		.filter(name => name.length <= maxNameLength && normalizeName(name).includes(typed));
	await interaction.respond([...new Set(names)].slice(0, 25).map(name => ({ name, value: name })));
};

/** Show someone the map around their own character, which only they can see */
export const showPersonalMap = async (interaction: ChatInputCommandInteraction<"cached">) => {
	const { channelId, user } = interaction;
	await interaction.deferReply({ flags: MessageFlags.Ephemeral });
	const answer = async (content: string) => {
		await interaction.editReply({ content, allowedMentions: { parse: [] } });
	};
	const [turn, modes] = await Promise.all([getActiveTurn(channelId), getModes(channelId)]);
	const obstacle = findObstacle(turn, modes);
	if (!turn || obstacle !== "")
		return answer(obstacle);

	const typed = interaction.options.getString("character");
	let character: string | undefined;
	if (typed === null) {
		character = await findCharacter(channelId, user.id, turn);
		if (character === undefined)
			return answer("Which character is yours? Use `/map me` again and pick one under **character**. I remember it for this channel.");
	}
	else {
		character = turn.combatants.find(({ name }) => name === typed)?.name
			?? turn.combatants.find(({ name }) => normalizeName(name) === normalizeName(typed))?.name;
		if (character === undefined)
			return answer(`❌ ${toPlain(typed)} is not in the initiative. Pick a name from the list under **character**.`);
		await saveCharacter(channelId, user.id, character);
	}

	const key = `${channelId}/${user.id}`;
	if (waitingChannels.has(key))
		return answer("Your map is already on its way.");
	waitingChannels.add(key);
	try {
		const outcome = await askTabs(interaction, character);
		if (outcome !== "posted")
			await answer([describeTurn(turn), describeFailure(outcome, "/map me", character), ...linkInitiative(turn, channelId)].join("\n"));
	}
	finally {
		waitingChannels.delete(key);
	}
};

/** Answer a command with the map as it is now, or with why that is not possible */
export const showMap = async (interaction: ChatInputCommandInteraction<"cached">) => {
	const { channelId, client } = interaction;
	const [turn, modes] = await Promise.all([getActiveTurn(channelId), getModes(channelId)]);
	const refuse = async (content: string) => {
		await interaction.reply({ content, flags: MessageFlags.Ephemeral });
	};
	const obstacle = findObstacle(turn, modes);
	if (!turn || obstacle !== "")
		return refuse(obstacle);
	if (waitingChannels.has(channelId) || Date.now() - (lastPictures.get(channelId) ?? 0) < minIntervalMs)
		return refuse("Someone else just asked for the map, or it was just posted. It is in this channel in a moment.");

	waitingChannels.add(channelId);
	try {
		await interaction.deferReply();
		const outcome = await askTabs(interaction);
		if (outcome === "posted")
			return;
		const notice = await interaction.editReply({
			content: [describeTurn(turn), describeFailure(outcome, "/map show"), ...linkInitiative(turn, channelId)].join("\n"),
			allowedMentions: { parse: [] }
		});
		await replaceNotice(client, channelId, notice.id, outcome === "closed" ? turn.messageId : undefined);
	}
	finally {
		waitingChannels.delete(channelId);
	}
};

/** Has to be called after the middleware is loaded, as these routes need the body and the rate limits */
export const initMapPictures = (client: Client) => {
	onTurn((channelId) => {
		const turnMs = Date.now();
		setTimeout(() => {
			// Turns can follow each other quickly, so their checks have to wait for each other to say it only once
			checkQueue = checkQueue
				.then(async () => checkTurn(client, channelId, turnMs))
				.catch(error => console.log("Could not check if the map was posted: ", error));
		}, noticeDelayMs);
	});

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

			const { pictures, distances, requestId } = upload;
			const lines = [describeTurn(turn), ...distances ? describeDistances(distances) : []];
			if (requestId !== null) {
				const request = typeof requestId === "string" ? requests.get(requestId) : undefined;
				if (request?.channelId !== channelId || request.result) {
					res.status(410).json({ error: "expired" });
					return;
				}
				const { character } = request;
				// Nobody else sees a personal map, so it does not replace the one in the channel
				if (character === undefined)
					lastPictures.set(channelId, Date.now());
				else
					lines.push(`-# Centered on ${toPlain(character)}, and only visible to you. For another one, use \`/map me\` with **character**.`);
				request.result = request.interaction.editReply(buildMessage(pictures, [...lines, ...linkInitiative(turn, channelId)].join("\n")))
					.then(async ({ id }) => {
						if (character === undefined)
							await replacePicture(client, channelId, id);
						return true;
					})
					.catch((error) => {
						console.log("Could not answer with the map: ", error);
						return false;
					});
				if (await request.result)
					res.status(204).end();
				else
					res.status(502).json({ error: "discord" });
				return;
			}

			if (Date.now() - (lastPictures.get(channelId) ?? 0) < minIntervalMs) {
				res.status(429).json({ error: "tooSoon" });
				return;
			}
			lastPictures.set(channelId, Date.now());

			try {
				await postPictures(client, channelId, pictures, lines.join("\n"));
				res.status(204).end();
			}
			catch (error) {
				console.log("Could not post the map picture: ", error);
				const isForbidden = error instanceof DiscordAPIError
					&& (error.code === RESTJSONErrorCodes.MissingPermissions || error.code === RESTJSONErrorCodes.MissingAccess);
				res.status(isForbidden ? 403 : 502).json({ error: isForbidden ? "permissions" : "discord" });
			}
		}
	);
};

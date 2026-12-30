import type { getActiveTurn } from "../database/combats.js";
import type { getModes } from "../database/mapLinks.js";
import type { Distances, Pictures } from "./mapUpload.js";
import { escapeMarkdown, MediaGalleryBuilder, MessageFlags, TextDisplayBuilder } from "discord.js";
import { getRoomUrl } from "../database/mapLinks.js";

// How many tokens are listed with their distance, and how long that list can be
const maxDistances = 10;
const maxDistancesLength = 1200;

export type Turn = NonNullable<Awaited<ReturnType<typeof getActiveTurn>>>;

export const describeTurn = ({ round, names: [name, ...others] }: Turn) => {
	const parts = [
		...round > 0 ? [`**Round ${round}**`] : [],
		...name !== undefined && others.length === 0 ? [`${escapeMarkdown(name)}'s turn`] : []
	];
	return parts.join(" · ") || "The map";
};

/** Names come from the room, so they should not change how the message looks */
export const toPlain = (text: string) => escapeMarkdown(text.replace(/\s+/g, " ").trim(), { maskedLink: true });

/** A list of the nearest tokens, as a message can not be longer than 2000 characters. The picture has the distances of all of them. */
export const describeDistances = ({ from, to }: Distances) => {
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

/**
 * A line with a link to the Owlbear room. With a turn, also one to the message of Avrae, which has the health and effects of everyone.
 * The token is that of the browser which sent the picture.
 */
export const describeLinks = async (channelId: string, turn?: Turn, token?: string) => {
	const roomUrl = await getRoomUrl(channelId, token);
	const links = [
		// The brackets keep Discord from adding a preview of the site below the map
		...roomUrl === undefined ? [] : [`[Open the Owlbear room](<${roomUrl}>)`],
		...turn === undefined || turn.guildId === "" ? [] : [`[Show the initiative](https://discord.com/channels/${turn.guildId}/${channelId}/${turn.messageId})`]
	];
	return links.length === 0 ? [] : [links.join(" · ")];
};

export const buildMessage = ([whole, closeUp]: Pictures, text: string) => {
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

export const noTab = "The GM has to open the room in the browser that is linked to this channel, with this channel selected in Initiative Leap.";

/** Why a tab did not share the map */
export type Failure = "failed" | "timeout" | "closed" | "notVisible";

export const describeFailure = (outcome: Failure, command: string, character = "") => ({
	closed: `⚠️ **I tried to get the map, but nobody who can share it has the Owlbear tab open.** ${noTab} Then use \`${command}\` again.`,
	timeout: `⚠️ **I tried to get the map, but the open Owlbear tab did not answer.** The GM can bring that tab to the front. Then use \`${command}\` again.`,
	failed: "⚠️ **An Owlbear tab is open, but it could not share the map.** The GM can see why under **Map in Discord** in Initiative Leap.",
	// The same words for each reason, as a difference would tell that there is a hidden token
	notVisible: `⚠️ **I can't find ${toPlain(character)} on the part of the map that players can see.** The token needs the same name as in Avrae, or a link by the GM in Initiative Leap, and has to be visible to players and out of the fog. \`/map show\` has the whole map.`
})[outcome];

/** Why there can't be a map in a channel, whatever tab is open */
export const findObstacle = (turn: Turn | undefined, modes: Awaited<ReturnType<typeof getModes>>) => {
	if (modes.length === 0)
		return "❌ No map is linked to this channel. The GM can set that up with `/map link`.";
	if (!turn)
		return "There is no active combat in this channel.";
	if (modes.every(mode => mode === "off"))
		return "The GM is not sharing the map now. They can start that under **Map in Discord** in Initiative Leap.";
	return "";
};

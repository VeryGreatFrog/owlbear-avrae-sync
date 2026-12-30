import type { AutocompleteInteraction, ChatInputCommandInteraction } from "discord.js";
import type { MapOutcome } from "../contract.js";
import type { Failure } from "./mapMessages.js";
import type { Tab } from "./mapTabs.js";
import { randomUUID } from "node:crypto";
import { MessageFlags } from "discord.js";
import { getActiveTurn } from "../database/combats.js";
import { findCharacter, normalizeName, saveCharacter } from "../database/mapCharacters.js";
import { getModes } from "../database/mapLinks.js";
import { describeFailure, describeLinks, describeTurn, findObstacle, toPlain } from "./mapMessages.js";
import { isTooSoon, replaceNotice } from "./mapPosts.js";
import { getTabs } from "./mapTabs.js";
import { maxNameLength } from "./mapUpload.js";

// How long a tab gets to draw the map when someone asks for it
const requestTimeoutMs = 20_000;

// The channels in which someone is waiting for a picture, and "channel/user" for those who wait for a personal one
const waitingChannels = new Set<string>();

export interface PictureRequest {
	channelId: string;
	interaction: ChatInputCommandInteraction<"cached">;
	/** The combatant to center the picture on, which is then only shown to who asked for it */
	character?: string;
	/** Set once the picture is received, with whether Discord accepted it */
	result?: Promise<boolean>;
}

/** The pictures which tabs were asked for, by request ID */
export const requests = new Map<string, PictureRequest>();

/** Ask one tab for a picture, which it uploads with the ID of the request */
const askTab = async (tab: Tab, request: PictureRequest): Promise<"posted" | Failure> => {
	const requestId = randomUUID();
	const { channelId, character } = request;
	requests.set(requestId, request);
	let outcome: Failure = "failed";
	try {
		const answer: MapOutcome | undefined = await tab.timeout(requestTimeoutMs).emitWithAck("drawMap", { channelId, requestId, character });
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
			await answer([describeTurn(turn), describeFailure(outcome, "/map me", character), ...await describeLinks(channelId, turn)].join("\n"));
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
	if (waitingChannels.has(channelId) || isTooSoon(channelId))
		return refuse("Someone else just asked for the map, or it was just posted. It is in this channel in a moment.");

	waitingChannels.add(channelId);
	try {
		await interaction.deferReply();
		const outcome = await askTabs(interaction);
		if (outcome === "posted")
			return;
		const notice = await interaction.editReply({
			content: [describeTurn(turn), describeFailure(outcome, "/map show"), ...await describeLinks(channelId, turn)].join("\n"),
			allowedMentions: { parse: [] }
		});
		await replaceNotice(client, channelId, notice.id, outcome === "closed" ? turn.messageId : undefined);
	}
	finally {
		waitingChannels.delete(channelId);
	}
};

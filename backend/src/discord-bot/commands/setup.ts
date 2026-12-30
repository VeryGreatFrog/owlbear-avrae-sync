import type { ChatInputCommandInteraction, PermissionsBitField } from "discord.js";
import type { Command } from "../modules.js";
import { DiscordAPIError, InteractionContextType, MessageFlags, PermissionFlagsBits, RESTJSONErrorCodes, SlashCommandBuilder } from "discord.js";
import { avraeId } from "../avrae.js";
import { describeMissing } from "../permissions.js";

const botPermissions = { "View Channel": PermissionFlagsBits.ViewChannel, "Read Message History": PermissionFlagsBits.ReadMessageHistory };
// Only pinned initiative messages are picked up. Manage Messages does not include pinning anymore.
const avraePermissions = { "View Channel": PermissionFlagsBits.ViewChannel, "Pin Messages": PermissionFlagsBits.PinMessages };

const describe = (name: string, required: Record<string, bigint>, permissions: Readonly<PermissionsBitField>) => {
	const missing = describeMissing(required, permissions);
	return missing === ""
		? `✅ ${name} has the permissions it needs here.`
		: `❌ ${name} is missing ${missing} here.`;
};

const checkAvrae = async (interaction: ChatInputCommandInteraction<"cached">) => {
	let avrae;
	try {
		avrae = await interaction.guild.members.fetch(avraeId);
	}
	catch (error) {
		if (error instanceof DiscordAPIError && error.code === RESTJSONErrorCodes.UnknownMember)
			return "❌ Avrae is not in this server. Add it from <https://avrae.io/>.";
		console.error("Could not look up Avrae: ", error);
		return "⚠️ I could not check Avrae. Make sure it has the **Pin Messages** permission.";
	}

	const permissions = interaction.channel?.permissionsFor(avrae);
	return permissions
		? describe("Avrae", avraePermissions, permissions)
		: "⚠️ I could not check Avrae in this channel. Make sure it has the **Pin Messages** permission.";
};

export default {
	data: new SlashCommandBuilder()
		.setName("setup")
		.setDescription("Get the server ID for Initiative Leap, and check the permissions in this channel")
		.setContexts(InteractionContextType.Guild),
	async execute(interaction) {
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });

		// Commands also work when only they were added to the server, but then the bot can not see any channel
		if (!interaction.inCachedGuild()) {
			await interaction.editReply("❌ I am not a member of this server, so I can't read the initiative. Add me again with the invite link.");
			return;
		}

		const checks = [describe("This bot", botPermissions, interaction.appPermissions), await checkAvrae(interaction)];
		const isReady = checks.every(check => check.startsWith("✅"));
		await interaction.editReply([
			"**Server ID**, to enter next to Server in Initiative Leap:",
			`\`\`\`\n${interaction.guildId}\n\`\`\``,
			`**Permissions in <#${interaction.channelId}>**`,
			...checks,
			"",
			isReady
				? "Start a combat here with `!init begin`, then choose this channel in Initiative Leap."
				: "Permissions are in the channel's settings. Use `/setup` again to check them after a change."
		].join("\n"));
	},
} satisfies Command;

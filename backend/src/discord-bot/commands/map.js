import { showMap, showPersonalMap, suggestCharacters } from "../../app/mapPictures.js";
import { codeMinutes, createCode, removeLinks } from "../../database/mapLinks.js";
import { InteractionContextType, MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
const getMissing = (permissions, isThread) => {
    const required = {
        "View Channel": PermissionFlagsBits.ViewChannel,
        ...isThread
            ? { "Send Messages in Threads": PermissionFlagsBits.SendMessagesInThreads }
            : { "Send Messages": PermissionFlagsBits.SendMessages },
        "Attach Files": PermissionFlagsBits.AttachFiles
    };
    return Object.entries(required).filter(([, flag]) => !permissions.has(flag)).map(([label]) => `**${label}**`).join(" and ");
};
const link = (interaction) => {
    const isThread = interaction.channel?.isThread() ?? false;
    // A link lets someone post pictures through the bot, so only give it to those who can post pictures here themselves
    const missing = getMissing(interaction.memberPermissions, isThread);
    if (missing !== "")
        return `❌ You need ${missing} in this channel to show a map here.`;
    const missingForBot = getMissing(interaction.appPermissions, isThread);
    if (missingForBot !== "")
        return `❌ I am missing ${missingForBot} here. Add that in the channel's settings and try again.`;
    return [
        "Enter this code under **Map in Discord** in Initiative Leap, with this channel selected there:",
        `\`\`\`\n${createCode(interaction.channelId, interaction.user.id)}\n\`\`\``,
        `It works once, for ${codeMinutes} minutes. Don't share it, as it lets someone post pictures here through me.`
    ].join("\n");
};
const unlink = async (interaction) => {
    const canRemoveAll = interaction.memberPermissions.has(PermissionFlagsBits.ManageMessages);
    const count = await removeLinks(interaction.channelId, canRemoveAll ? undefined : interaction.user.id);
    if (count === 0)
        return canRemoveAll ? "No map is linked to this channel." : "You have not linked a map to this channel.";
    return "✅ The map is no longer shared here. Use `/map link` to start again.";
};
export default {
    data: new SlashCommandBuilder()
        .setName("map")
        .setDescription("Show the Owlbear map in this channel during combat")
        .setContexts(InteractionContextType.Guild)
        .addSubcommand(command => command.setName("show").setDescription("Show the Owlbear map, whose turn it is and the distances as they are now"))
        .addSubcommand(command => command
        .setName("me")
        .setDescription("Show the Owlbear map around your own character, only to you")
        .addStringOption(option => option
        .setName("character")
        .setDescription("Your character, which I remember for this channel")
        .setAutocomplete(true)))
        .addSubcommand(command => command.setName("link").setDescription("Get a code to show your Owlbear map in this channel"))
        .addSubcommand(command => command.setName("unlink").setDescription("Stop showing the map in this channel")),
    async autocomplete(interaction) {
        await suggestCharacters(interaction);
    },
    async execute(interaction) {
        // Everyone sees this answer, unlike those of the other commands
        if (interaction.inCachedGuild() && interaction.options.getSubcommand() === "show") {
            await showMap(interaction);
            return;
        }
        if (interaction.inCachedGuild() && interaction.options.getSubcommand() === "me") {
            await showPersonalMap(interaction);
            return;
        }
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        if (!interaction.inCachedGuild()) {
            await interaction.editReply("❌ I am not a member of this server. Add me again with the invite link.");
            return;
        }
        await interaction.editReply(interaction.options.getSubcommand() === "link" ? link(interaction) : await unlink(interaction));
    },
};

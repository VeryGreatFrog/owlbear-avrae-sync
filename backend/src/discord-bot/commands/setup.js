import { InteractionContextType, MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { describeMissing } from "../permissions.js";
import { buildStartAlias } from "../startAlias.js";
// The bot looks messages up after a change, so seeing the channel is not enough
const botPermissions = { "View Channel": PermissionFlagsBits.ViewChannel, "Read Message History": PermissionFlagsBits.ReadMessageHistory };
const toCodeBlock = (text) => `\`\`\`\n${text}\n\`\`\``;
export default {
    data: new SlashCommandBuilder()
        .setName("setup")
        .setDescription("Get the !start command you need for every combat, and the server ID for Initiative Leap")
        .setContexts(InteractionContextType.Guild),
    async execute(interaction) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        // Commands also work when only they were added to the server, but then the bot can not see any channel
        if (!interaction.inCachedGuild()) {
            await interaction.editReply("❌ This bot is not a member of this server, so it can't read the initiative. Add it again with the invite link.");
            return;
        }
        const missing = describeMissing(botPermissions, interaction.appPermissions);
        const content = [
            ...missing === ""
                ? []
                : [
                    "> ❌ **This bot can't see this channel.**",
                    `> Give it ${missing} in the channel's settings, or it can't follow a combat here.`,
                    ""
                ],
            "## ⚠️ Combats must be started with `!start`",
            "> This bot can't see a combat that was started with `!init begin`.",
            "> Discord only shows this bot messages that mention it, and `!start` puts that mention in the name of the combat.",
            "",
            "### 1. Add `!start` to Avrae, once per server",
            toCodeBlock(buildStartAlias(interaction.client.user.id)),
            "> This needs Administrator, or a role named `Server Aliaser` or `Dragonspeaker`.",
            "> Without those, change `!servalias` to `!alias` to add it only for yourself.",
            "",
            "### 2. Start a combat",
            toCodeBlock("!start"),
            "> Options like `!start dyn` work too. Don't use `-name`, as that replaces the mention.",
            "> For a whole encounter, copy the alias under another name, like `encounter`, and add lines below it, like `!init madd goblin -n 3`. It can have up to 20 commands, and only works for a new combat.",
            "",
            "**Already running a combat?** Type these in its channel, one at a time:",
            toCodeBlock("!start"),
            toCodeBlock("!init next"),
            "> The combat shows up at its next change, so any other change works instead of `!init next` too.",
            "",
            "### 3. Connect Initiative Leap",
            "Enter this ID next to **Server**, then choose the channel of the combat:",
            toCodeBlock(interaction.guildId)
        ].join("\n");
        await interaction.editReply({ content, allowedMentions: { parse: [] } });
    },
};

import { Events, MessageFlags } from "discord.js";
import { getOutage } from "../../app/status.js";
export default {
    name: Events.InteractionCreate,
    async execute(interaction) {
        if (!interaction.isAutocomplete() && !interaction.isChatInputCommand())
            return;
        const command = interaction.client.commands.get(interaction.commandName);
        if (interaction.isAutocomplete()) {
            await command?.autocomplete?.(interaction).catch(error => console.error("Could not make suggestions: ", error));
            return;
        }
        if (!command) {
            console.error(`No command matching ${interaction.commandName} was found.`);
            return;
        }
        try {
            // Without the database, the answer would be that nothing is linked or going on
            if (interaction.commandName === "map" && getOutage() === "database")
                throw new Error("The database can't be reached");
            await command.execute(interaction);
        }
        catch (error) {
            console.error(`Could not answer /${interaction.commandName}: `, error);
            const content = getOutage() === "database"
                ? "⚠️ I can't reach my database right now. Try again in a few minutes."
                : "⚠️ Something went wrong, so I could not do that. Try again in a moment.";
            // Discord may not accept this answer either, like when the command took too long
            try {
                if (interaction.deferred && !interaction.replied)
                    await interaction.editReply(content);
                else if (interaction.replied)
                    await interaction.followUp({ content, flags: MessageFlags.Ephemeral });
                else
                    await interaction.reply({ content, flags: MessageFlags.Ephemeral });
            }
            catch (answerError) {
                console.error("Could not tell that the command failed: ", answerError);
            }
        }
    },
};

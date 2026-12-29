import { Events, MessageFlags } from "discord.js";
export default {
    name: Events.InteractionCreate,
    async execute(interaction) {
        if (!interaction.isAutocomplete() && !interaction.isChatInputCommand())
            return;
        const command = interaction.client.commands.get(interaction.commandName);
        if (interaction.isAutocomplete()) {
            await command?.autocomplete?.(interaction)?.catch((error) => console.error("Could not make suggestions: ", error));
            return;
        }
        if (!command) {
            console.error(`No command matching ${interaction.commandName} was found.`);
            return;
        }
        try {
            await command.execute(interaction);
        }
        catch (error) {
            console.error(error);
            const answer = { content: "There was an error while executing this command!", flags: MessageFlags.Ephemeral };
            if (interaction.replied || interaction.deferred)
                await interaction.followUp(answer);
            else
                await interaction.reply(answer);
        }
    },
};

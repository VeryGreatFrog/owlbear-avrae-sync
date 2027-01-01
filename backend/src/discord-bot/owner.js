import { Team } from "discord.js";
import { getReadyClient } from "./readyClient.js";
/** The Discord ID of the owner of the bot, or nothing until the bot is logged in. For the application of a team, that is the owner of the team. */
export const getOwnerId = async () => {
    const application = await getReadyClient()?.application.fetch();
    const owner = application?.owner;
    return owner instanceof Team ? owner.ownerId ?? undefined : owner?.id;
};

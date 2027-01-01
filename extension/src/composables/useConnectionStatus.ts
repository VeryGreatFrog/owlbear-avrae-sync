/* Describes whether the tokens can follow a combat, and what is missing for that */
import type { Ref } from "vue";
import type { GuildData, GuildProblem } from "../types";
import { computed } from "vue";
import IconWaiting from "~icons/lucide/hourglass";
import IconLive from "~icons/lucide/radio";
import drawer from "../managers/combat/Drawer";
import tokenManager from "../managers/combat/TokenManager";
import room from "../managers/room/RoomSettings";
import { server } from "../socket";

/** What is known about the connected Discord server, see useGuild.ts */
interface Guild {
	guildData: Ref<GuildData | undefined>;
	guildProblem: Ref<GuildProblem | undefined>;
	isBlocked: Ref<boolean>;
	isGM: Ref<boolean>;
}

export const useConnectionStatus = ({ guildData, guildProblem, isBlocked, isGM }: Guild) => {
	const hasCombats = computed(() => Object.keys(guildData.value?.channels ?? {}).length > 0);

	/** The name of the connected channel, when it has a combat */
	const connectedName = computed(() => Object.values(guildData.value?.channels ?? {}).find(channels => room.channelId in channels)?.[room.channelId]);

	/** The names of the channels with a combat which was started in a way that the bot can't read */
	const unreadable = computed(() => {
		const channels = guildData.value?.unreadableChannels ?? {};
		const connected = channels[room.channelId];
		// While a combat is followed, those in other channels don't matter
		if (connected !== undefined || connectedName.value !== undefined)
			return connected === undefined ? [] : [connected];
		return Object.values(channels);
	});
	const isFollowing = computed(() => connectedName.value !== undefined && unreadable.value.length === 0);

	/** The name of the connected channel while it has no combat, as it is not in the list then */
	const waitingName = computed(() => {
		if (room.channelId === "" || connectedName.value !== undefined)
			return undefined;
		return guildData.value?.endedChannels?.[room.channelId] ?? guildData.value?.unreadableChannels?.[room.channelId] ?? "This channel";
	});

	/** What is missing before the tokens can follow a combat, if anything */
	const problem = computed(() => {
		if (!server.isOnline)
			return { type: "offline", title: "Can't reach Initiative Leap", help: "Tokens don't update right now. Trying again..." } as const;
		if (server.outage === "discord")
			return { type: "offline", title: "Waiting for Discord", help: "The server is connecting to Discord. Tokens don't update until then." } as const;
		if (server.outage === "database")
			return { type: "offline", title: "Initiative Leap has an outage", help: "The server can't reach its database, so tokens don't update right now." } as const;
		if (room.guildId === "") {
			return {
				type: "server",
				title: "No server connected",
				help: isGM.value ? "Type /setup in Discord to get your server ID, and the !start command which every combat needs." : "The GM has to connect a Discord server first."
			} as const;
		}
		if (guildProblem.value === "unknownServer") {
			return {
				type: "server",
				title: "Server not found",
				help: isGM.value ? "Check the ID, and that the Initiative Leap bot has been added to that server." : "The GM has to check the server ID."
			} as const;
		}
		if (guildProblem.value !== undefined)
			return { type: "offline", title: "Can't load this Discord server", help: "Trying again..." } as const;
		if (isBlocked.value) {
			return {
				type: "access",
				title: "No access to this channel",
				help: isGM.value
					? "The Initiative Leap bot can't read it, so tokens don't update. Type /setup there to see which permissions are missing."
					: "The Initiative Leap bot can't read it. The GM has to check its permissions in Discord."
			} as const;
		}
		if (tokenManager.problem === "load")
			return { type: "offline", title: "Can't load the initiative", help: "Tokens may be out of date. Trying again..." } as const;
		if (tokenManager.problem === "draw") {
			return {
				type: "draw",
				title: "Some tokens could not be updated",
				help: "Owlbear did not accept a change. Press Force a resync to draw everything again."
			} as const;
		}
		if (room.channelId !== "")
			return undefined;
		if (!isGM.value)
			return { type: "channel", title: "No channel connected", help: "The GM has to choose the channel of the combat." } as const;
		return {
			type: "channel",
			title: "No channel connected",
			help: hasCombats.value
				? "Choose the channel or thread of your combat."
				: "There is no active combat in this server. Start one in Discord with !start, then choose its channel or thread here."
		} as const;
	});

	/** How the connected combat is followed, when nothing is missing */
	const connection = computed(() => {
		if (guildData.value?.unreadableChannels?.[room.channelId] !== undefined) {
			return {
				type: "waiting",
				icon: IconWaiting,
				title: "Can't read this combat",
				help: "It was not started with !start, so tokens don't update."
			} as const;
		}
		if (connectedName.value === undefined) {
			return {
				type: "waiting",
				icon: IconWaiting,
				title: "Waiting for a combat",
				help: "It shows up by itself after !start in this channel. After !init begin, it does not."
			} as const;
		}
		// The combat is known in Discord, but could not be fetched yet
		if (tokenManager.combatStatus !== "active")
			return { type: "waiting", icon: IconWaiting, title: "Loading the combat...", help: undefined } as const;
		// Players only take over from the GM when this room allows it
		if (!drawer.isAvailable) {
			return {
				type: "waiting",
				icon: IconWaiting,
				title: "Waiting for the GM",
				help: "The initiative below is live, but players can't update the tokens in this room."
			} as const;
		}
		return { type: "live", icon: IconLive, title: `Following combat in ${connectedName.value}`, help: undefined } as const;
	});

	return { hasCombats, connectedName, unreadable, isFollowing, waitingName, problem, connection };
};

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import IconConfirm from "~icons/lucide/check";
import IconWaiting from "~icons/lucide/hourglass";
import IconChannel from "~icons/lucide/message-square";
import IconEdit from "~icons/lucide/pencil";
import IconLive from "~icons/lucide/radio";
import IconServer from "~icons/lucide/server";
import IconDisconnected from "~icons/lucide/unplug";
import room from "../managers/ChannelConnection";
import drawer from "../managers/combat/Drawer";
import tokenManager from "../managers/combat/TokenManager";
import { server } from "../socket";
import { useGuild } from "../useGuild";
import { useIsGM } from "../useIsGM";
import StartCommand from "./StartCommand.vue";

const isGM = useIsGM();
const { guildData, guildProblem, isBlocked, setGuild } = useGuild();

// What is in the input, which is only saved in the room once it is confirmed
const guildId = ref(room.guildId);
const isEditingGuild = ref(false);
const isEditingChannel = ref(false);

const saveGuild = async () => {
	isEditingGuild.value = false;
	await setGuild(guildId.value);
};

watch(guildId, saveGuild);
// Another GM can change the server as well
watch(() => room.guildId, (id) => {
	guildId.value = id;
});
watch(isEditingGuild, (isEditing) => {
	if (isEditing)
		isEditingChannel.value = false;
});

const onSelectChannel = async (event: Event) => {
	await room.setChannel((event.target as HTMLSelectElement).value);
	isEditingChannel.value = false;
};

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
		return { type: "offline", title: "Initiative Leap has an outage", help: "The server can't reach its database, so tokens don't update right now. It keeps trying." } as const;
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
</script>

<template>
	<StartCommand v-if="guildData && !isFollowing" :alias="guildData.startAlias" :unreadable="unreadable" :is-following="false" />
	<section v-if="problem || guildData" class="connection" :class="problem ? 'disconnected' : connection.type">
		<div v-if="problem" class="status" role="status">
			<h2><IconDisconnected /> {{ problem.title }}</h2>
			<p>
				{{ problem.help }}
				<a v-if="isGM && problem.type === 'server'" href="/help.html#install" target="_blank">How to set it up</a>
			</p>
		</div>
		<div v-else class="status" role="status">
			<h2><component :is="connection.icon" /> {{ connection.title }}</h2>
			<p v-if="connection.help" class="muted">
				{{ connection.help }}
			</p>
		</div>
		<div class="row">
			<span class="label muted"><IconServer /> Server</span>
			<template v-if="!isEditingGuild && !(isGM && room.guildId === '')">
				<span v-if="guildData?.metadata.guildName" class="value">{{ guildData.metadata.guildName }}</span>
				<span v-else-if="room.guildId === ''" class="value muted">None</span>
				<span v-else class="value">{{ room.guildId }}</span>
				<button v-if="isGM" type="button" class="quiet icon" title="Change server" aria-label="Change server" @click="isEditingGuild = true">
					<IconEdit />
				</button>
			</template>
			<template v-else>
				<input
					v-model.lazy="guildId" type="text" placeholder="Enter a server ID" aria-label="Server ID"
					pattern="\d{16,}" title="Enter a valid server ID" @blur="isEditingGuild = false"
				>
				<button type="button" class="quiet icon" title="Confirm" aria-label="Confirm" @click="saveGuild()">
					<IconConfirm />
				</button>
			</template>
		</div>
		<div v-if="guildData?.channels" class="row">
			<span class="label muted"><IconChannel /> Channel</span>
			<template v-if="!isEditingChannel && !(isGM && room.channelId === '' && hasCombats)">
				<span v-if="connectedName" class="value">{{ connectedName }}</span>
				<span v-else-if="room.channelId === ''" class="value muted">None</span>
				<span v-else class="value">{{ waitingName }}</span>
				<button v-if="isGM && (hasCombats || room.channelId !== '')" type="button" class="quiet icon" title="Change channel" aria-label="Change channel" @click="isEditingChannel = true">
					<IconEdit />
				</button>
			</template>
			<select v-else :value="room.channelId" class="wide" aria-label="Channel" @change="onSelectChannel" @blur="isEditingChannel = false">
				<option v-if="waitingName" :value="room.channelId">
					{{ waitingName }} (no combat)
				</option>
				<option v-if="!hasCombats" disabled value="d">
					No channels found in this server. Start a combat with !start.
				</option>
				<option v-else value="">
					{{ room.channelId === "" ? "Choose a channel or thread" : "No channel" }}
				</option>
				<optgroup v-for="channels, category of guildData.channels" :key="category" :label="category.toLowerCase()">
					<option v-for="name, channelId in channels" :key="channelId" :value="channelId">
						{{ name }}
					</option>
				</optgroup>
			</select>
		</div>
	</section>
	<section v-else class="muted">
		Waiting for Discord...
	</section>
	<StartCommand v-if="guildData && isFollowing" :alias="guildData.startAlias" :unreadable="[]" is-following />
</template>

<style scoped>
.connection {
	display: grid;
	gap: 0.125rem;
}

.row {
	display: grid;
	grid-template-columns: 5rem minmax(0, 1fr) var(--control-height);
	gap: 0.5rem;
	align-items: center;
	min-height: var(--control-height);
}

.label {
	display: flex;
	align-items: center;
	gap: 0.4rem;

	svg {
		flex: none;
		width: 14px;
		height: 14px;
	}
}

.value {
	overflow-wrap: anywhere;
}

.disconnected {
	background-color: color-mix(in srgb, var(--warning) 10%, transparent);
}

.live {
	background-color: color-mix(in srgb, var(--success) 10%, transparent);
}

.status {
	display: grid;
	gap: 0.25rem;
	margin-bottom: 0.375rem;
	font-size: 0.8125rem;

	h2 {
		display: flex;
		align-items: center;
		gap: 0.4rem;
	}

	svg {
		flex: none;
	}

	a {
		color: var(--accent);
	}
}

.disconnected h2 {
	color: var(--warning);
}

.live h2 {
	color: var(--success);

	svg {
		animation: pulse 2s ease-in-out infinite;
	}
}

@keyframes pulse {
	50% {
		opacity: 0.4;
	}
}

@media (prefers-reduced-motion: reduce) {
	.live h2 svg {
		animation: none;
	}
}

.wide {
	grid-column: 2 / -1;
}
</style>

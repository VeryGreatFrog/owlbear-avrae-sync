<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import IconConfirm from "~icons/lucide/check";
import IconWaiting from "~icons/lucide/hourglass";
import IconChannel from "~icons/lucide/message-square";
import IconEdit from "~icons/lucide/pencil";
import IconLive from "~icons/lucide/radio";
import IconServer from "~icons/lucide/server";
import IconDisconnected from "~icons/lucide/unplug";
import room from "../managers/ChannelConnection";
import tokenManager from "../managers/TokenManager";
import { socket } from "../socket";
import { useHasGM } from "../useHasGM";
import { useIsGM } from "../useIsGM";

/** What the backend knows about a server, see backend/src/discord-bot/events/ready.ts */
interface GuildData {
	metadata: {
		guildName: string;
	};
	/** The names of the channels with a combat, by category name and channel ID */
	channels: Record<string, Record<string, string>>;
	/** The names of the channels in which the last combat ended, by channel ID */
	endedChannels?: Record<string, string>;
}

const isGM = useIsGM();
const hasOtherGM = useHasGM();

// What is in the input, which is only saved in the room once it is confirmed
const guildId = ref(room.guildId);
const guildData = ref<GuildData>();
const isLoadingGuild = ref(false);
const isEditingGuild = ref(false);
const isEditingChannel = ref(false);
// Whether the backend can be reached at all
const isOnline = ref(true);

const loadGuild = () => {
	isEditingGuild.value = false;
	if (room.guildId === "") {
		guildData.value = undefined;
		isLoadingGuild.value = false;
		return;
	}
	isLoadingGuild.value = true;
	socket.emit("getChannels", room.guildId, (response: { data?: GuildData }) => {
		// Stay connected to a channel without a combat, so that its next combat is picked up
		guildData.value = response.data;
		isLoadingGuild.value = false;
	});
};
const saveGuild = async () => {
	isEditingGuild.value = false;
	guildData.value = undefined;
	await room.setGuild(guildId.value);
	loadGuild();
};
loadGuild();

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

const onConnect = () => {
	isOnline.value = true;
	// An answer which was under way when the connection was lost never arrives
	loadGuild();
};
const onOffline = () => {
	isOnline.value = false;
};
const onUpdateGuild = (id: string) => {
	if (id === room.guildId)
		loadGuild();
};
onMounted(() => {
	socket.on("connect", onConnect);
	socket.on("disconnect", onOffline);
	socket.on("connect_error", onOffline);
	socket.on("updateGuild", onUpdateGuild);
});
onUnmounted(() => {
	socket.off("connect", onConnect);
	socket.off("disconnect", onOffline);
	socket.off("connect_error", onOffline);
	socket.off("updateGuild", onUpdateGuild);
});

const hasCombats = computed(() => Object.keys(guildData.value?.channels ?? {}).length > 0);

/** The name of the connected channel, when it has a combat */
const connectedName = computed(() => Object.values(guildData.value?.channels ?? {}).find(channels => room.channelId in channels)?.[room.channelId]);

/** The name of the connected channel while it has no combat, as it is not in the list then */
const waitingName = computed(() => {
	if (room.channelId === "" || connectedName.value !== undefined)
		return undefined;
	return guildData.value?.endedChannels?.[room.channelId] ?? "This channel";
});

/** What is missing before the tokens can follow a combat, if anything */
const problem = computed(() => {
	if (!isOnline.value)
		return { type: "offline", title: "Can't reach Initiative Leap", help: "Tokens don't update right now. Trying again..." } as const;
	if (room.guildId === "") {
		return {
			type: "server",
			title: "No server connected",
			help: isGM.value ? "Paste the ID of your Discord server to start." : "The GM has to connect a Discord server first."
		} as const;
	}
	if (!guildData.value) {
		return {
			type: "server",
			title: "Server not found",
			help: isGM.value ? "Check the ID, and that the sync bot has been added to that server." : "The GM has to check the server ID."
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
			: "There is no active combat in this server. Start one in Discord with !init begin, then choose its channel or thread here."
	} as const;
});

/** How the connected combat is followed, when nothing is missing */
const connection = computed(() => {
	if (connectedName.value === undefined) {
		return {
			type: "waiting",
			icon: IconWaiting,
			title: "Waiting for a combat",
			help: "It shows up by itself after !init begin in this channel."
		} as const;
	}
	// The combat is known in Discord, but could not be fetched yet
	if (tokenManager.combatStatus !== "active")
		return { type: "waiting", icon: IconWaiting, title: "Loading the combat...", help: undefined } as const;
	// Only the extension of a GM draws on the tokens
	if (!isGM.value && !hasOtherGM.value) {
		return {
			type: "waiting",
			icon: IconWaiting,
			title: "Waiting for the GM",
			help: "The initiative below is live, but tokens only update while the GM is in the room."
		} as const;
	}
	return { type: "live", icon: IconLive, title: "Live: following this combat", help: undefined } as const;
});
</script>

<template>
	<section v-if="!isLoadingGuild || !isOnline || guildData" class="connection" :class="problem ? 'disconnected' : connection.type">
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
					No channels found in this server. Have you started Avrae Initiative?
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

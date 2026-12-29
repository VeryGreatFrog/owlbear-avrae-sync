<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import room from "../managers/ChannelConnection";
import { socket } from "../socket";
import { useIsGM } from "../useIsGM";
import OBR from "@owlbear-rodeo/sdk";
import IconConfirm from "~icons/lucide/check";
import IconEdit from "~icons/lucide/pencil";
import IconDisconnected from "~icons/lucide/unplug";

const isGM = useIsGM();

const guildId = ref(room.guildId);
onMounted(() => {
	guildId.value = room.guildId
})
const isLoadingGuild = ref(false)

const isEditingGuild = ref(false);
const guildData = ref<Response["data"] | null>();

const updateGuild = async (shouldSet = true,) => {
	isEditingGuild.value = false
	if (shouldSet) await room.setGuild(guildId.value, true);


	if (room.guildId !== "")  {
		isLoadingGuild.value = true
		socket.emit("getChannels", room.guildId, async (response: Response) => {
			if (response.data) {
				// Stay connected to a channel without a combat, so that its next combat is picked up
				guildData.value = response.data;
			}
			else {
				guildData.value = null;
				//OBR.notification.show("Could not retrieve this server", "WARNING")
			}
			isLoadingGuild.value = false
		}) 
	} else {
		guildData.value = null
		isLoadingGuild.value = false
	}
}
watch(() => guildId.value, () => {
	updateGuild()
});
updateGuild(false)

interface Response {
	status: "ok" | "error";
	error?: any;
	data: {
		metadata: {
			guildName: string;
		};
		channels: Record<string, Record<string, string>>;
		endedChannels?: Record<string, string>;
	};
}

const channelName = computed(() => {
	if (!guildData?.value?.channels) return "No valid channel"
	const combinedObject = Object.values(guildData.value.channels).reduce((acc, child) => {
		return { ...acc, ...child };
	}, {});

	return combinedObject[room.channelId]
})

// The connected channel is not in the list while it has no combat
const waitingChannel = computed(() => {
	if (room.channelId === "" || channelName.value) return undefined;
	return guildData.value?.endedChannels?.[room.channelId] ?? "This channel";
})

const isEditingChannel = ref(false)
const onSelectChannel = async (event: Event) => {
	await room.setChannel((event.target as HTMLSelectElement).value, true)
	isEditingChannel.value = false;
}

// Another GM can change the server as well
watch(() => room.guildId, (id) => {
	if (id !== guildId.value) guildId.value = id;
})

// Whether the backend can be reached at all
const isOnline = ref(true);
const onConnect = () => {
	isOnline.value = true;
	// An answer which was under way when the connection was lost never arrives
	void updateGuild(false);
};
const onOffline = () => {
	isOnline.value = false;
};
onMounted(() => {
	socket.on("connect", onConnect);
	socket.on("disconnect", onOffline);
	socket.on("connect_error", onOffline);
});
onUnmounted(() => {
	socket.off("connect", onConnect);
	socket.off("disconnect", onOffline);
	socket.off("connect_error", onOffline);
});

const hasCombats = computed(() => Object.keys(guildData.value?.channels ?? {}).length > 0);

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

watch(() => isEditingGuild.value, () => {
	if (isEditingGuild.value) {
		isEditingChannel.value = false
	}
})


socket.on("updateGuild", async (serverId) => {
	if (serverId === room.guildId) {
		await updateGuild(false)
	}
})
</script>

<template>
	<section v-if="!isLoadingGuild || !isOnline" class="connection" :class="{ disconnected: problem }">
		<div v-if="problem" class="problem" role="status">
			<h2><IconDisconnected /> {{ problem.title }}</h2>
			<p>
				{{ problem.help }}
				<a v-if="isGM && problem.type === 'server'" href="/help.html#install" target="_blank">How to set it up</a>
			</p>
		</div>
		<div class="row">
			<span class="muted">Server</span>
			<template v-if="!isEditingGuild && !(isGM && room.guildId === '')">
				<span v-if="guildData?.metadata.guildName" class="value">{{ guildData.metadata.guildName }}</span>
				<span v-else-if="room.guildId === ''" class="value muted">None</span>
				<span v-else class="value">{{ room.guildId }}</span>
				<button v-if="isGM" type="button" class="quiet icon" title="Change server" aria-label="Change server" @click="isEditingGuild = true">
					<IconEdit />
				</button>
			</template>
			<template v-else>
				<input v-model.lazy="guildId" type="text" placeholder="Enter a server ID" aria-label="Server ID"
					pattern="\d{16,}" title="Enter a valid server ID" @blur="isEditingGuild = false">
				<button type="button" class="quiet icon" title="Confirm" aria-label="Confirm" @click="updateGuild()">
					<IconConfirm />
				</button>
			</template>
		</div>
		<div v-if="guildData?.channels" class="row">
			<span class="muted">Channel</span>
			<template v-if="!isEditingChannel && !(isGM && room.channelId === '' && hasCombats)">
				<span v-if="channelName" class="value">{{ channelName }}</span>
				<span v-else-if="room.channelId === ''" class="value muted">None</span>
				<span v-else class="value">{{ waitingChannel }} <span class="muted">(waiting for the next combat)</span></span>
				<button v-if="isGM && (hasCombats || room.channelId !== '')" type="button" class="quiet icon" title="Change channel" aria-label="Change channel" @click="isEditingChannel = true">
					<IconEdit />
				</button>
			</template>
			<select v-else :value="room.channelId" class="wide" aria-label="Channel" @change="onSelectChannel" @blur="isEditingChannel = false">
				<option v-if="waitingChannel" :value="room.channelId">{{ waitingChannel }} (no combat)</option>
				<option v-if="Object.keys(guildData.channels).length === 0" disabled value="d"> No channels found in this server. Have you started Avrae Initiative?</option>
				<option v-else value="">{{ room.channelId === "" ? "Choose a channel or thread" : "No channel" }}</option>
				<optgroup v-for="catChannels, cat of guildData.channels" :key="cat" :label="cat.toLowerCase()">
					<option v-for="channelName, channelId in catChannels" :key="channelId" :value="channelId">
						{{ channelName }}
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
	gap: .125rem;
}

.row {
	display: grid;
	grid-template-columns: 4rem minmax(0, 1fr) var(--control-height);
	gap: .5rem;
	align-items: center;
	min-height: var(--control-height);
}

.value {
	overflow-wrap: anywhere;
}

.disconnected {
	background-color: color-mix(in srgb, var(--warning) 10%, transparent);
}

.problem {
	display: grid;
	gap: .25rem;
	margin-bottom: .375rem;
	font-size: .8125rem;

	h2 {
		display: flex;
		align-items: center;
		gap: .4rem;
		color: var(--warning);
	}

	svg {
		flex: none;
	}

	a {
		color: var(--accent);
	}
}

.wide {
	grid-column: 2 / -1;
}
</style>

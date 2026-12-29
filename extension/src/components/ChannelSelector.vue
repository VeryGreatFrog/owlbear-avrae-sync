<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import room from "../managers/ChannelConnection";
import { socket } from "../socket";
import OBR from "@owlbear-rodeo/sdk";
import IconConfirm from "~icons/lucide/check";
import IconEdit from "~icons/lucide/pencil";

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
				guildData.value = response.data;

				if (!guildData.value || !guildData.value.channels) return
				const combinedObject = Object.values(guildData.value.channels).reduce((acc, child) => {
					return { ...acc, ...child };
				}, {});

				if (!Object.keys(combinedObject).includes(room.channelId)) {
					await room.setChannel("", true)
				}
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
	};
}

const channelName = computed(() => {
	if (!guildData?.value?.channels) return "No valid channel"
	const combinedObject = Object.values(guildData.value.channels).reduce((acc, child) => {
		return { ...acc, ...child };
	}, {});

	return combinedObject[room.channelId]
})

const isEditingChannel = ref(false)
const channelId = ref(room.channelId)
watch(() => channelId.value, async () => {
	await room.setChannel(channelId.value, true)
	isEditingChannel.value = false;

})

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
	<section v-if="!isLoadingGuild" class="connection">
		<div class="row">
			<span class="muted">Server</span>
			<template v-if="!isEditingGuild">
				<span v-if="guildData?.metadata.guildName" class="value">{{ guildData.metadata.guildName }}</span>
				<span v-else-if="room.guildId === ''" class="value muted">Not linked to a server.</span>
				<span v-else class="value warning">This is not a valid server ({{ room.guildId }}).</span>
				<button type="button" class="quiet icon" title="Change server" aria-label="Change server" @click="isEditingGuild = true">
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
		<div class="row">
			<span class="muted">Channel</span>
			<span v-if="!guildData?.channels" class="value muted">First select a valid server.</span>
			<template v-else-if="!isEditingChannel">
				<span v-if="channelName" class="value">{{ channelName }}</span>
				<span v-else-if="room.channelId === ''" class="value muted">Not linked to a channel.</span>
				<span v-else class="value warning" @click="isEditingChannel = true">This is not a valid channel ({{ room.channelId }}).</span>
				<button type="button" class="quiet icon" title="Change channel" aria-label="Change channel" @click="isEditingChannel = true">
					<IconEdit />
				</button>
			</template>
			<select v-else v-model.lazy="channelId" class="wide" aria-label="Channel" @blur="isEditingChannel = false">
				<option v-if="Object.keys(guildData.channels).length === 0" disabled value="d"> No channels found in this server. Have you started Avrae Initiative?</option>
				<option v-else value=""> --- No Channel --- </option>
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

.warning {
	color: var(--warning);
}

.wide {
	grid-column: 2 / -1;
}
</style>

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
	<div class="table" v-if="!isLoadingGuild">
		<div class="guild">
			<b>
				{{ isEditingGuild ? 'Choose server' : 'Server' }}
				<IconEdit v-if="!isEditingGuild" @click="isEditingGuild = true" />
			</b>
			<div class="input">
				<template v-if="!isEditingGuild">
					<span v-if="guildData?.metadata.guildName">
						<u> {{ guildData.metadata.guildName }}</u>
					</span>
					<span v-else-if="room.guildId === ''">
						Not linked to a server.
					</span>
					<span v-else>
						This is not a valid server. ({{ room.guildId }}).
					</span>
				</template>
				<template v-else>
					<span>Enter a server ID</span>
					<div class="check-wrapper">
						<input v-if="isEditingGuild" v-model.lazy="guildId" type="text" placeholder="Guild ID"
						pattern="\d{16,}" title="Enter a valid guild ID" @blur="isEditingGuild = false">
						<IconConfirm @click="updateGuild()" />
					</div>
				</template>
			</div>
		</div>
		<div class="channel" v-if="guildData?.channels">
			<b> {{ isEditingChannel ? 'Choose channel' : 'Channel' }}
				<IconEdit v-if="!isEditingChannel" @click="isEditingChannel = true" />
			</b>
			<div class="input">
				<template v-if="!isEditingChannel">
					<span v-if="channelName">
						<u>{{ channelName }}</u>
					</span>
					<span v-else-if="room.channelId === ''">
						Not linked to a channel.
					</span>
					<span v-else @click="isEditingChannel = true">
						This is not a valid channel ({{ room.channelId }})
					</span>
				</template>
				<template v-else>
					<select v-if="guildData" v-model.lazy="channelId" placeholder="Select channel.."
						@blur="isEditingChannel = false">
						<option v-if="Object.keys(guildData.channels).length === 0" disabled value="d"> No channels found in this server. Have you started Avrae Initiative?</option>
						<option v-else value=""> --- No Channel --- </option>
						<optgroup v-for="catChannels, cat of guildData.channels" :key="cat" :label="cat.toLowerCase()">
							<option v-for="channelName, channelId in catChannels" :key="channelId" :value="channelId">
								{{ channelName }}
							</option>
						</optgroup>
					</select>
				</template>
			</div>
		</div>
		<div v-else>
			<b> Channel</b>
			<div class="input">
				First select a valid server
			</div>
		</div>
	</div>
	<div class="loading" v-else>
		Waiting for Discord...
	</div>
</template>

<style scoped>
.table {
	display: grid;
	grid-template-columns: 1fr 1fr;
	margin-inline: 1rem;
	gap: .2rem;

	.guild, .channel {
		max-width: 1fr;
	}

	.check-wrapper {
		display: flex;
	}


	svg {
		cursor: pointer;
		padding-inline: .2rem;
		display: inline-flex;
		font-size: medium;
		height: 14px;
		width: 14px;
		margin: auto;
		translate: 0 2px;
		color: white;
	}

	.input {
		display: grid;
		grid-template-columns: 1fr;
		grid-template-rows: 1fr;
		select {
			margin-top: .2rem;
			width: 100%;
		}
	}

	b {
		font-size: 1.15rem
	}

	input:invalid {
		border: 1px solid red
	}
}

.loading {
	margin: auto;
}
</style>

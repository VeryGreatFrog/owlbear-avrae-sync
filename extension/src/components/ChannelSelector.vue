<script setup lang="ts">
import { ref, watch } from "vue";
import IconConfirm from "~icons/lucide/check";
import IconChannel from "~icons/lucide/message-square";
import IconEdit from "~icons/lucide/pencil";
import IconServer from "~icons/lucide/server";
import IconDisconnected from "~icons/lucide/unplug";
import { useConnectionStatus } from "../composables/useConnectionStatus";
import { useGuild } from "../composables/useGuild";
import { useIsGM } from "../composables/useIsGM";
import room from "../managers/room/RoomSettings";
import StartCommand from "./StartCommand.vue";

const isGM = useIsGM();
const { guildData, guildProblem, isBlocked, setGuild } = useGuild();
const { hasCombats, connectedName, unreadable, isFollowing, waitingName, problem, connection } = useConnectionStatus({ guildData, guildProblem, isBlocked, isGM });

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

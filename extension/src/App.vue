<script setup lang="ts">
import IconStop from "~icons/lucide/circle-stop";
import IconClear from "~icons/lucide/eraser";
import IconCurrentTurn from "~icons/lucide/locate-fixed";
import IconResync from "~icons/lucide/refresh-cw";
import ChannelSelector from "./components/ChannelSelector.vue";
import InitiativeList from "./components/InitiativeList.vue";
import MapInDiscord from "./components/MapInDiscord.vue";
import NameLinks from "./components/NameLinks.vue";
import ShortenedNotice from "./components/ShortenedNotice.vue";
import room from "./managers/ChannelConnection";
import { showCurrentTurn } from "./managers/CurrentTurn";
import tokenManager from "./managers/TokenManager";
import { useIsGM } from "./useIsGM";

const isGM = useIsGM();
</script>

<template>
	<header>
		<img src="/favicon.svg" alt="" width="28" height="28">
		<h1>Initiative Leap</h1>
	</header>
	<main>
		<ChannelSelector />
		<ShortenedNotice />
		<section class="actions">
			<button v-if="isGM" type="button" class="primary" :disabled="room.channelId === ''" @click="showCurrentTurn()">
				<IconCurrentTurn /> Show current turn
			</button>
			<button type="button" :disabled="room.channelId === ''" @click="tokenManager.forceUpdate()">
				<IconResync /> Force a resync
			</button>
			<button type="button" @click="tokenManager.clear()">
				<IconClear /> Clear
			</button>
			<button type="button" @click="tokenManager.clear(true)">
				<IconStop /> Clear & Stop
			</button>
		</section>
		<InitiativeList />
		<NameLinks />
		<MapInDiscord v-if="isGM" />
	</main>
	<footer v-if="room.lastUpdateMs" class="muted">
		Last update: {{ new Date(room.lastUpdateMs).toLocaleString() }}
	</footer>
</template>

<style scoped>
header {
	display: flex;
	align-items: center;
	gap: .5rem;
	padding: .625rem var(--gutter);
	border-bottom: 1px solid var(--line);
}

main > :deep(*) {
	padding: .75rem var(--gutter);
}

main > :deep(* + *), footer {
	border-top: 1px solid var(--line);
}

.actions {
	display: flex;
	flex-wrap: wrap;
	gap: .5rem;

	button {
		flex: 1 1 auto;
	}

	.primary {
		flex-basis: 100%;
		border-color: color-mix(in srgb, var(--accent) 45%, transparent);
		background-color: color-mix(in srgb, var(--accent) 16%, transparent);

		&:hover {
			background-color: color-mix(in srgb, var(--accent) 26%, transparent);
		}
	}
}

footer {
	padding: .5rem var(--gutter);
}
</style>

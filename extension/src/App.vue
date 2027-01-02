<script setup lang="ts">
import IconHelp from "~icons/lucide/circle-question-mark";
import IconStop from "~icons/lucide/circle-stop";
import IconClear from "~icons/lucide/eraser";
import IconCurrentTurn from "~icons/lucide/locate-fixed";
import IconResync from "~icons/lucide/refresh-cw";
import ChannelSelector from "./components/ChannelSelector.vue";
import DeadTokens from "./components/DeadTokens.vue";
import InitiativeList from "./components/InitiativeList.vue";
import MapInDiscord from "./components/MapInDiscord.vue";
import MissingTokens from "./components/MissingTokens.vue";
import MovementList from "./components/MovementList.vue";
import NameLinks from "./components/NameLinks.vue";
import RoomConfiguration from "./components/RoomConfiguration.vue";
import ShortenedNotice from "./components/ShortenedNotice.vue";
import StartNotice from "./components/StartNotice.vue";
import { useIsGM } from "./composables/useIsGM";
import { showCurrentTurn } from "./managers/combat/CurrentTurn";
import tokenManager from "./managers/combat/TokenManager";
import { clearMovement } from "./managers/movement/Movement";
import room from "./managers/room/RoomSettings";

const isGM = useIsGM();

/** Remove everything from the map. With `stop`, also disconnect the channel. */
const clear = async (stop = false) => {
	await clearMovement();
	await tokenManager.clear(stop);
};
</script>

<template>
	<header>
		<img src="/icons/favicon.svg" alt="" width="28" height="28">
		<h1>Initiative Leap</h1>
		<a href="/help.html" target="_blank" class="help"><IconHelp /> Help</a>
	</header>
	<main>
		<StartNotice />
		<ChannelSelector />
		<ShortenedNotice />
		<section class="actions">
			<button v-if="isGM" type="button" class="primary" :disabled="room.channelId === ''" @click="showCurrentTurn()">
				<IconCurrentTurn /> Show current turn
			</button>
			<button type="button" :disabled="room.channelId === ''" @click="tokenManager.forceUpdate()">
				<IconResync /> Force a resync
			</button>
			<button type="button" @click="clear()">
				<IconClear /> Clear
			</button>
			<button type="button" @click="clear(true)">
				<IconStop /> Clear & Stop
			</button>
		</section>
		<MovementList />
		<RoomConfiguration v-if="isGM" />
		<InitiativeList />
		<DeadTokens />
		<MissingTokens />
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
	gap: 0.5rem;
	padding: 0.625rem var(--gutter);
	border-bottom: 1px solid var(--line);
}

.help {
	display: inline-flex;
	align-items: center;
	gap: 0.3rem;
	margin-left: auto;
	color: var(--muted);
	font-size: 0.8125rem;
	text-decoration: none;

	&:hover {
		color: var(--text);
		text-decoration: underline;
	}

	svg {
		width: 14px;
		height: 14px;
	}
}

main > :deep(*) {
	padding: 0.75rem var(--gutter);
}

main > :deep(* + *),
footer {
	border-top: 1px solid var(--line);
}

.actions {
	display: flex;
	flex-wrap: wrap;
	gap: 0.5rem;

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
	padding: 0.5rem var(--gutter);
}
</style>

<script setup lang="ts">
import IconStop from "~icons/lucide/circle-stop";
import IconClear from "~icons/lucide/eraser";
import IconCurrentTurn from "~icons/lucide/locate-fixed";
import IconResync from "~icons/lucide/refresh-cw";
import ChannelSelector from "./components/ChannelSelector.vue";
import NameLinks from "./components/NameLinks.vue";
import room from "./managers/ChannelConnection";
import { showCurrentTurn } from "./managers/CurrentTurn";
import tokenManager from "./managers/TokenManager";
import { useIsGM } from "./useIsGM";

const isGM = useIsGM();
</script>

<template>
	<section class="container">
		<div class="header">
			<h1> Draconic Watch </h1>
		</div>
		<div class="channel">
			<ChannelSelector />
		</div>
		<div v-if="isGM" class="buttons">
			<h2> Combat </h2>
			<button type="button" @click="showCurrentTurn()">
				<IconCurrentTurn /> Show current turn
			</button>
		</div>
		<div class="buttons compact">
			<h2> Sync Buttons </h2>
			<button type="button" @click="tokenManager.forceUpdate()">
				<IconResync /> Force a resync
			</button>
			<button type="button" @click="tokenManager.clear()">
				<IconClear /> Clear
			</button>
			<button type="button" @click="tokenManager.clear(true)">
				<IconStop /> Clear & Stop
			</button>
		</div>
		<NameLinks />
		<div v-if="room.lastUpdateMs" class="status">
			<h2> Status </h2>
			Received last update: {{ new Date(room.lastUpdateMs).toLocaleString() }}
		</div>
	</section>
</template>

<style scoped>
.header {
	h1 {
		font-size: 1.5rem;
		padding-bottom: .5rem;
	}

	background: rgb(83,83,131);
	background: linear-gradient(180deg, rgb(25, 25, 52) 0%, rgb(25, 25, 52) 60%, rgba(36,36,36,1) 100%);
	margin-bottom: .5rem;
}



.buttons {
	display: grid;
	gap: 1rem 0;
	width: 	50%;
	margin: auto;
	h2 {
		margin-block: 1.5rem 0;
	}

	button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: .4rem;
	}

	&.compact {
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		gap: .5rem;
		width: auto;
		margin-inline: 1rem;

		h2 {
			flex-basis: 100%;
		}

		button {
			white-space: nowrap;
		}
	}
}
</style>

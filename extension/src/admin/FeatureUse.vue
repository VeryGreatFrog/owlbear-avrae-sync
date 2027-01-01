<script setup lang="ts">
import type { Feature } from "../types";
import { computed } from "vue";
import { countOf } from "../text";

const props = defineProps<{
	/** In how many rooms each feature was used */
	counts: Record<Feature, number>;
	/** How many rooms are connected to a channel */
	connectedRooms: number;
}>();

const featureNames: Record<Feature, string> = {
	map: "Map posted in Discord",
	movement: "Movement shown",
	placeTokens: "Missing tokens placed",
	deleteDead: "Dead creatures deleted",
	copyTargets: "Targets copied",
	nameLinks: "Names linked",
	showTurn: "Current turn or a combatant shown"
};

/** With the one that is used in the most rooms first */
const features = computed(() => (Object.keys(featureNames) as Feature[])
	.map(feature => ({ feature, name: featureNames[feature], rooms: props.counts[feature], share: Math.min(1, props.counts[feature] / Math.max(1, props.connectedRooms)) }))
	.sort((a, b) => b.rooms - a.rooms));
</script>

<template>
	<section>
		<h2>What is used</h2>
		<p class="muted">
			In how many rooms in the last 30 days. The bars compare that with the {{ countOf(connectedRooms, "room") }} connected to a Discord channel.
		</p>
		<ul class="list">
			<li v-for="{ feature, name, rooms, share } in features" :key="feature">
				<span>{{ name }}</span>
				<span class="bar"><i :style="{ width: `${share * 100}%` }" /></span>
				<span class="number">{{ rooms }}</span>
			</li>
		</ul>
	</section>
</template>

<style scoped>
li {
	display: grid;
	grid-template-columns: minmax(8rem, 16rem) minmax(0, 1fr) 2.5rem;
	align-items: center;
	gap: 0.75rem;
}

.bar {
	height: 8px;
	border-radius: 4px;
	background-color: var(--panel);

	i {
		display: block;
		height: 100%;
		border-radius: 0 4px 4px 0;
		background-color: #8484e8;
	}
}
</style>

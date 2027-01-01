<script setup lang="ts">
import type { AdminOverview } from "../types";
import { computed } from "vue";
import DayChart from "./DayChart.vue";
import { formatDay, formatTime } from "./format";

const props = defineProps<{
	overview: AdminOverview;
	/** When the overview was loaded */
	loadedAt: number;
}>();

const dayMs = 24 * 60 * 60 * 1000;
// A chart of the first few days would look like there is nothing else
const minDays = 30;

/** Every day from the first one which was saved until now, also the ones which were not saved */
const days = computed(() => {
	const saved = new Map(props.overview.days.map(entry => [entry.day, entry]));
	const today = Math.floor(props.loadedAt / dayMs) * dayMs;
	const amount = Math.max(minDays, Math.round((today - Math.min(today, ...saved.keys())) / dayMs) + 1);
	return Array.from({ length: amount }, (_, index) => {
		const day = today - (amount - 1 - index) * dayMs;
		return { day, servers: saved.get(day)?.servers, rooms: saved.get(day)?.rooms };
	});
});
const savedDays = computed(() => [...props.overview.days].reverse());
</script>

<template>
	<section>
		<h2>Growth</h2>
		<div class="charts">
			<DayChart title="Servers with the bot" :days="days.map(({ day, servers: value }) => ({ day, value }))" />
			<DayChart title="Rooms opened per day" :days="days.map(({ day, rooms: value }) => ({ day, value }))" />
		</div>
		<details>
			<summary>Show as a table</summary>
			<div class="scroll">
				<table>
					<thead>
						<tr>
							<th>Day (UTC)</th>
							<th class="number">
								Servers
							</th>
							<th class="number">
								Rooms
							</th>
						</tr>
					</thead>
					<tbody>
						<tr v-for="{ day, servers: amount, rooms } in savedDays" :key="day">
							<td>{{ formatDay(day) }}</td>
							<td class="number">
								{{ amount ?? "?" }}
							</td>
							<td class="number">
								{{ rooms }}
							</td>
						</tr>
					</tbody>
				</table>
			</div>
		</details>
		<h3>Servers that added or removed the bot last</h3>
		<p v-if="overview.serverChanges.length === 0" class="muted">
			None yet.
		</p>
		<ul v-else class="list changes">
			<li v-for="{ name, isAdded, at } in overview.serverChanges" :key="`${name} ${isAdded} ${at}`">
				<span>{{ isAdded ? "Added" : "Removed" }}</span> {{ name }} <span class="muted">{{ formatTime(at) }}</span>
			</li>
		</ul>
	</section>
</template>

<style scoped>
.charts {
	display: grid;
	grid-template-columns: repeat(auto-fit, minmax(min(100%, 20rem), 1fr));
	gap: 0.75rem;
}

.changes {
	max-height: 12rem;
	overflow-y: auto;
	overflow-wrap: anywhere;

	span:first-child {
		display: inline-block;
		width: 4.5rem;
		color: var(--muted);
	}
}
</style>

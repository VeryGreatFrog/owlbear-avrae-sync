<script setup lang="ts">
import { computed, ref } from "vue";

const props = defineProps<{
	title: string;
	/** One for each day without gaps, with the oldest first. A day without a value was not saved. */
	days: { day: number; value?: number }[];
}>();

const formatDay = (day: number) => new Date(day).toLocaleDateString(undefined, { dateStyle: "medium", timeZone: "UTC" });

/** The day under the pointer, or chosen with the arrow keys */
const chosen = ref<number>();
const shown = computed(() => props.days[chosen.value ?? props.days.length - 1]);

/** A round number which is not below any value */
const top = computed(() => {
	const highest = Math.max(1, ...props.days.map(({ value }) => value ?? 0));
	const unit = 10 ** Math.floor(Math.log10(highest));
	return [1, 2, 3, 4, 5, 6, 8, 10].map(step => step * unit).find(step => step >= highest) ?? highest;
});

const move = (step: number) => {
	const last = props.days.length - 1;
	chosen.value = Math.min(last, Math.max(0, (chosen.value ?? last) + step));
};
</script>

<template>
	<figure>
		<figcaption>
			{{ title }}
			<span v-if="shown" aria-live="polite"><b>{{ shown.value?.toLocaleString() ?? "?" }}</b> <span class="muted">{{ formatDay(shown.day) }}</span></span>
		</figcaption>
		<div class="plot">
			<span class="muted">{{ top.toLocaleString() }}</span>
			<div
				class="columns" tabindex="0" role="group" :aria-label="`${title}. Use the arrow keys to go through the days.`"
				@keydown.left.prevent="move(-1)" @keydown.right.prevent="move(1)" @blur="chosen = undefined" @pointerleave="chosen = undefined"
			>
				<div v-for="({ day, value }, index) in days" :key="day" :class="{ chosen: index === chosen }" @pointerenter="chosen = index">
					<i v-if="value" :style="{ height: `${value / top * 100}%` }" />
				</div>
			</div>
			<span class="muted">0</span>
		</div>
		<p v-if="days.length > 0" class="muted range">
			<span>{{ formatDay(days[0]!.day) }}</span>
			<span>{{ formatDay(days[days.length - 1]!.day) }}</span>
		</p>
	</figure>
</template>

<style scoped>
figure {
	margin: 0;
	padding: 0.75rem var(--gutter);
	border-radius: var(--radius);
	background-color: var(--panel);
}

figcaption {
	display: flex;
	flex-wrap: wrap;
	justify-content: space-between;
	gap: 0.25rem 1rem;
	margin-bottom: 0.75rem;
}

.plot {
	display: grid;
	grid-template-columns: auto minmax(0, 1fr);
	column-gap: 0.5rem;
	height: 8rem;

	> span {
		grid-column: 1;
		line-height: 1;
		text-align: right;
		font-variant-numeric: tabular-nums;
	}

	> span:last-child {
		align-self: end;
	}
}

.columns {
	display: flex;
	grid-row: 1 / 3;
	grid-column: 2;
	border-top: 1px solid var(--line);
	border-bottom: 1px solid var(--line);

	div {
		display: flex;
		flex: 1;
		align-items: flex-end;
		justify-content: center;
		min-width: 0;
		padding: 0 1px;
	}

	i {
		width: 100%;
		max-width: 24px;
		min-height: 2px;
		border-radius: 4px 4px 0 0;
		/* A bit darker than the accent, which is too light to fill a shape with */
		background-color: #8484e8;
	}

	.chosen {
		background-color: var(--line);
	}

	.chosen i {
		background-color: var(--accent);
	}
}

.range {
	display: flex;
	justify-content: space-between;
	margin: 0.375rem 0 0;
}
</style>

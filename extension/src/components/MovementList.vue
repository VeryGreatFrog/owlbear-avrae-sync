<script setup lang="ts">
import IconUndo from "~icons/lucide/undo-2";
import room from "../managers/ChannelConnection";
import movement, { undoAllMoves, undoFrom, undoLastMoves } from "../managers/Movement";
import { useIsGM } from "../useIsGM";

const isGM = useIsGM();

const getUndoTitle = (index: number, count: number) => index === count - 1
	? "Undo this move"
	: `Undo this move and the ${count - index - 1} after it`;
</script>

<template>
	<section v-if="isGM || movement.undoable.length > 0" class="movement">
		<div class="title">
			<h2>Movement</h2>
			<button v-if="movement.undoable.length > 1" type="button" class="quiet" @click="undoAllMoves()">
				<IconUndo /> Undo all
			</button>
			<label v-if="isGM" title="Show how far the current token has moved, for everyone in this room">
				<input type="checkbox" :checked="room.tracksMovement" @change="room.setMovementTracking(($event.target as HTMLInputElement).checked)">
				Track in this room
			</label>
		</div>
		<div v-for="{ id, name, distances, total } in movement.undoable" :key="id" class="token">
			<span class="name">{{ name }}</span>
			<strong>{{ total }}</strong>
			<div class="segments">
				<button
					v-for="(distance, index) in distances" :key="index" type="button" class="segment"
					:title="getUndoTitle(index, distances.length)" :aria-label="`${distance ?? `Move ${index + 1}`}. ${getUndoTitle(index, distances.length)}`"
					@click="undoFrom(id, index)"
				>
					{{ distance ?? `Move ${index + 1}` }}
				</button>
				<button type="button" class="segment" @click="undoLastMoves([id])">
					<IconUndo /> Undo last
				</button>
			</div>
		</div>
	</section>
</template>

<style scoped>
.movement {
	display: grid;
	gap: 0.375rem;
}

.title {
	display: flex;
	align-items: center;
	gap: 0.5rem;

	h2 {
		margin-right: auto;
	}

	button {
		height: 1.375rem;
	}
}

label {
	display: flex;
	align-items: center;
	gap: 0.375rem;
	font-size: 0.8125rem;
	cursor: pointer;
}

input {
	width: 1rem;
	height: 1rem;
	margin: 0;
	accent-color: var(--accent);
}

.token {
	display: grid;
	grid-template-columns: minmax(0, 1fr) auto;
	gap: 0.25rem 0.5rem;
	font-size: 0.8125rem;
}

.name {
	overflow-wrap: anywhere;
}

.segments {
	display: flex;
	flex-wrap: wrap;
	grid-column: 1 / -1;
	gap: 0.25rem;
}

.segment {
	height: 1.5rem;
	padding: 0 0.5rem;
	font-size: 0.75rem;

	/* Everything which a click takes back */
	&:hover,
	&:hover ~ .segment:not(:last-child) {
		border-color: var(--warning);
		text-decoration: line-through;
	}

	&:last-child {
		margin-left: auto;
		text-decoration: none;
	}
}
</style>

<script setup lang="ts">
import { computed, reactive, watch } from "vue";
import IconDelete from "~icons/lucide/trash-2";
import IconUndo from "~icons/lucide/undo-2";
import deleting, { deadTokens, deleteDeadTokens, isNumbered, undoableCount, undoDeleting } from "../managers/tokens/DeadTokens";
import { useIsGM } from "../useIsGM";

const isGM = useIsGM();

const getNames = (isCertain: boolean) => [...new Set(deadTokens.value.map(({ name }) => name).filter(name => isNumbered(name) === isCertain))];
const creatures = computed(() => getNames(true));
// These can be player characters, so they are only deleted when the GM says so
const unsure = computed(() => getNames(false));
const ticked = reactive(new Set<string>());
// Someone who is healed and dies again has to be chosen again
watch(unsure, names => [...ticked].filter(name => !names.includes(name)).forEach(name => ticked.delete(name)));

const chosenIds = computed(() => deadTokens.value.filter(({ name }) => isNumbered(name) || ticked.has(name)).map(({ id }) => id));

const toggle = (name: string) => ticked.has(name) ? ticked.delete(name) : ticked.add(name);
const countTokens = (amount: number) => `${amount} ${amount === 1 ? "token" : "tokens"}`;
</script>

<template>
	<section v-if="isGM && (deadTokens.length > 0 || undoableCount > 0)" class="dead">
		<div class="title">
			<h2>Dead Creatures</h2>
			<button v-if="undoableCount > 0" type="button" class="quiet" :disabled="deleting.isBusy" title="Put back the tokens which were just deleted" @click="undoDeleting()">
				<IconUndo /> Undo {{ countTokens(undoableCount) }}
			</button>
			<button v-if="chosenIds.length > 0" type="button" :disabled="deleting.isBusy" title="Delete them from the scene" @click="deleteDeadTokens(chosenIds)">
				<IconDelete /> Delete {{ countTokens(chosenIds.length) }}
			</button>
		</div>
		<p v-if="creatures.length > 0" class="names">
			{{ creatures.join(", ") }}
		</p>
		<template v-if="unsure.length > 0">
			<p class="muted">
				These could be player characters. Tick who to delete as well:
			</p>
			<label v-for="name in unsure" :key="name">
				<input type="checkbox" :checked="ticked.has(name)" @change="toggle(name)">
				<span>{{ name }}</span>
			</label>
		</template>
	</section>
</template>

<style scoped>
.dead {
	display: grid;
	gap: 0.375rem;
}

.title,
label {
	display: flex;
	align-items: center;
	gap: 0.5rem;
}

.title h2 {
	flex: 1;
	min-width: 0;
}

.title button {
	height: 1.5rem;
}

.names,
label {
	font-size: 0.8125rem;
	overflow-wrap: anywhere;
}

label {
	cursor: pointer;
}
</style>

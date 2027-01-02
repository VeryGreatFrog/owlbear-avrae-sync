<script setup lang="ts">
import { computed, reactive } from "vue";
import IconUndo from "~icons/lucide/undo-2";
import IconRemove from "~icons/lucide/x";
import { useIsGM } from "../composables/useIsGM";
import { missingNames } from "../managers/tokens/MissingTokens";
import tokenImages, { getKind } from "../managers/tokens/TokenImages";
import placing, { placeMissingTokens, undoableIds, undoPlacing } from "../managers/tokens/TokenPlacing";
import { countOf } from "../text";

const isGM = useIsGM();

// What the GM wants no token for, like a lair action
const skipped = reactive(new Set<string>());

const kinds = computed(() => {
	const names = new Map<string, string[]>();
	for (const name of missingNames.value)
		names.set(getKind(name), [...names.get(getKind(name)) ?? [], name]);
	return [...names].map(([kind, members]) => ({ kind, members, image: tokenImages.find(kind) }));
});
const chosen = computed(() => kinds.value.filter(({ kind }) => !skipped.has(kind)));
const count = computed(() => chosen.value.reduce((total, { members }) => total + members.length, 0));

const toggle = (kind: string) => skipped.has(kind) ? skipped.delete(kind) : skipped.add(kind);
</script>

<template>
	<section v-if="isGM && (kinds.length > 0 || undoableIds.length > 0)" class="missing">
		<div class="title">
			<h2>Missing Tokens</h2>
			<button v-if="undoableIds.length > 0" type="button" class="quiet" :disabled="placing.isBusy" title="Remove the tokens which were just placed" @click="undoPlacing()">
				<IconUndo /> Undo {{ countOf(undoableIds.length, "token") }}
			</button>
			<button v-if="count > 0" type="button" :disabled="placing.isBusy" title="Place them near the middle of your view" @click="placeMissingTokens(chosen.map(({ kind }) => kind))">
				Place {{ countOf(count, "token") }}
			</button>
		</div>
		<div v-for="{ kind, members, image } in kinds" :key="kind" class="kind">
			<label :title="members.join(', ')">
				<input type="checkbox" :checked="!skipped.has(kind)" @change="toggle(kind)">
				<span>{{ members.length === 1 ? members[0] : `${kind} ×${members.length}` }}</span>
			</label>
			<button type="button" class="image" :title="`Choose an image from your Owlbear library for every ${kind}`" @click="tokenImages.choose(kind)">
				<img v-if="image" :src="image.image.url" alt="" width="18" height="18">
				<span>{{ image ? image.name : "Choose image" }}</span>
			</button>
			<button v-if="image" type="button" class="quiet icon" :title="`Use a plain token for ${kind}`" :aria-label="`Use a plain token for ${kind}`" @click="tokenImages.remove(kind)">
				<IconRemove />
			</button>
		</div>
		<label v-if="kinds.length > 0" title="When this is off, players see new creatures right away. Player characters are always visible.">
			<input type="checkbox" role="switch" :checked="placing.hidesCreatures" @change="placing.setHiding(($event.target as HTMLInputElement).checked)">
			<span>Hide new creatures from players</span>
		</label>
	</section>
</template>

<style scoped>
.missing {
	display: grid;
	grid-template-columns: minmax(0, 1fr);
	gap: 0.375rem;
}

.title,
.kind,
label {
	display: flex;
	align-items: center;
	gap: 0.5rem;
}

.title h2,
label {
	flex: 1;
	min-width: 0;
}

label {
	font-size: 0.8125rem;
	cursor: pointer;

	span {
		overflow-wrap: anywhere;
	}
}

.kind button {
	height: 1.5rem;
}

.kind .icon {
	width: 1.5rem;
}

.image {
	max-width: 50%;
	padding: 0 0.5rem;
	font-size: 0.75rem;

	img {
		flex: none;
		object-fit: contain;
	}

	span {
		overflow: hidden;
		text-overflow: ellipsis;
	}
}
</style>

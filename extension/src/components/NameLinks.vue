<script setup lang="ts">
import { computed } from "vue";
import { useIsGM } from "../composables/useIsGM";
import tokenManager from "../managers/combat/TokenManager";
import room from "../managers/room/RoomSettings";
import { matchedNames, missingNames } from "../managers/tokens/MissingTokens";
import nameLinks, { normalizeName } from "../managers/tokens/NameLinks";

const isGM = useIsGM();

const combatantNames = computed(() => Object.keys(tokenManager.combatants));
const tokenNames = computed(() => [...new Set(tokenManager.tokenNames.values())].sort((a, b) => a.localeCompare(b)));
// Links for combatants which are not in the current combat, these are kept for the next time they show up
const otherLinks = computed(() => Object.entries(nameLinks.links).filter(([name]) => !combatantNames.value.includes(name)));

const isInScene = (name: string) => tokenNames.value.some(tokenName => normalizeName(tokenName) === normalizeName(name));
const automaticLabel = (name: string) => matchedNames.value.has(name) ? "Same name" : "No matching token";

const onSelect = (combatantName: string, event: Event) => {
	void nameLinks.setLink(combatantName, (event.target as HTMLSelectElement).value);
};
</script>

<template>
	<section v-if="isGM" class="links">
		<h2>Name Links</h2>
		<p v-if="combatantNames.length === 0" class="muted">
			{{ room.channelId === "" ? "Connect a channel to see its combatants." : "No combatants found in this channel." }}
		</p>
		<p v-else class="muted">
			Choose a token for combatants whose names differ.
		</p>
		<div v-if="combatantNames.length > 0 || otherLinks.length > 0" class="columns">
			<h3>Avrae combatant</h3>
			<h3>Owlbear token</h3>
		</div>
		<template v-if="combatantNames.length > 0">
			<label v-for="name in combatantNames" :key="name">
				<span>{{ name }} <span v-if="tokenManager.combatants[name]?.groupSize" class="muted">(group)</span></span>
				<select :value="nameLinks.links[name] ?? ''" :class="{ missing: missingNames.has(name) }" @change="onSelect(name, $event)">
					<option value="">
						{{ automaticLabel(name) }}
					</option>
					<option v-if="nameLinks.links[name] && !tokenNames.includes(nameLinks.links[name])" :value="nameLinks.links[name]">
						{{ nameLinks.links[name] }}{{ isInScene(nameLinks.links[name]) ? "" : " (not in this scene)" }}
					</option>
					<option v-for="tokenName in tokenNames" :key="tokenName" :value="tokenName">
						{{ tokenName }}
					</option>
				</select>
			</label>
		</template>
		<template v-if="otherLinks.length > 0">
			<h3 class="other">
				Not in this combat
			</h3>
			<div v-for="[name, tokenName] in otherLinks" :key="name" class="saved">
				<span>{{ name }}</span>
				<span>{{ tokenName }}</span>
				<button type="button" class="quiet" @click="nameLinks.setLink(name, '')">
					Forget
				</button>
			</div>
		</template>
	</section>
</template>

<style scoped>
.links {
	display: grid;
	gap: 0.375rem;
}

.columns {
	margin-top: 0.25rem;
}

.other {
	margin-top: 0.5rem;
}

label,
.saved,
.columns {
	display: grid;
	grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
	gap: 0.5rem;
	align-items: center;
}

/* The remove button shares the second column with the token name */
.saved {
	grid-template-columns: calc(50% - 0.25rem) minmax(0, 1fr) auto;
}

span {
	overflow-wrap: anywhere;
}

.missing {
	color: var(--warning);
}

/* The other choices in the list are fine */
.missing option {
	color: var(--text);
}
</style>

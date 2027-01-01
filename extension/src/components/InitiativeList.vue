<script setup lang="ts">
import type { CombatantData } from "../types";
import { computed } from "vue";
import IconMissing from "~icons/lucide/map-pin-off";
import { useIsGM } from "../composables/useIsGM";
import { showCombatant } from "../managers/combat/CurrentTurn";
import { getHealthDisplay } from "../managers/combat/MonsterHealth";
import tokenManager from "../managers/combat/TokenManager";
import { isDead } from "../managers/markers/HealthMarkers";
import { missingNames } from "../managers/tokens/MissingTokens";

const isGM = useIsGM();

const getHealth = (combatant: CombatantData) => {
	const { hp, maxHp, thp, hpStatus, groupSize } = combatant;
	if (groupSize !== undefined)
		return `${groupSize} combatants`;
	// The words would tell more than a bar without them. Who is dead can always be seen by the skull.
	if (!isGM.value && getHealthDisplay(combatant) !== "words" && !isDead(hpStatus))
		return "";
	if (maxHp !== undefined)
		return `${hp ?? 0}/${maxHp}${(thp ?? 0) === 0 ? "" : ` +${thp}`} HP`;
	return hpStatus === "None" ? "" : hpStatus;
};

// The notes can start with the AC, which is not an effect
const getEffects = ({ conditions }: CombatantData) =>
	conditions?.split(", ").filter(effect => effect !== "" && !/^ac -?\d+$/.test(effect)).join(", ");

const getTitle = (name: string) => missingNames.value.has(name)
	? `No token in this scene matches ${name}. Check the names, link one under Name Links, or place one under Missing Tokens.`
	: `Show ${name} on the map`;

// The same lines as in Avrae's message, in the same order. The members of a group which it shows as one line are left out.
const rows = computed(() => {
	const combatants = Object.values(tokenManager.combatants).filter(({ isHidden }) => !isHidden);
	return combatants.map((combatant, index) => ({
		name: combatant.name,
		initiative: combatant.initiative,
		// Avrae shows the name of a group on a line of its own
		groupHeader: combatant.group !== undefined && combatants[index - 1]?.group !== combatant.group ? combatant.group : undefined,
		isMember: combatant.group !== undefined,
		isCurrentTurn: Boolean(combatant.isCurrentTurn),
		health: getHealth(combatant),
		effects: getEffects(combatant)
	}));
});
</script>

<template>
	<section v-if="tokenManager.combatStatus === 'active'" class="initiative">
		<div class="title">
			<h2>Initiative</h2>
			<span class="muted">{{ tokenManager.round > 0 ? `Round ${tokenManager.round}` : "Not started yet" }}</span>
		</div>
		<p v-if="rows.length === 0" class="muted">
			Nobody has joined the combat yet.
		</p>
		<ol v-else>
			<template v-for="row in rows" :key="row.name">
				<li v-if="row.groupHeader" class="group muted">
					<span class="number">{{ row.initiative }}</span>
					<span>{{ row.groupHeader }}</span>
				</li>
				<li :class="{ current: row.isCurrentTurn, member: row.isMember }" :aria-current="row.isCurrentTurn || undefined">
					<component
						:is="isGM ? 'button' : 'div'" :type="isGM ? 'button' : undefined" class="row"
						:title="isGM ? getTitle(row.name) : undefined" @click="isGM && showCombatant(row.name)"
					>
						<span class="number">{{ row.isMember ? "" : row.initiative }}</span>
						<span class="name">{{ row.name }} <IconMissing v-if="isGM && missingNames.has(row.name)" class="missing" role="img" aria-label="No matching token" /></span>
						<span class="health">{{ row.health }}</span>
						<span v-if="row.effects" class="effects muted">{{ row.effects }}</span>
					</component>
				</li>
			</template>
		</ol>
	</section>
</template>

<style scoped>
.initiative {
	display: grid;
	gap: 0.375rem;
}

.title {
	display: flex;
	align-items: baseline;
	justify-content: space-between;
}

ol {
	margin: 0 -0.5rem;
	padding: 0;
	list-style: none;
}

.row,
.group {
	display: grid;
	grid-template-columns: 1.5rem minmax(0, 1fr) auto;
	gap: 0 0.5rem;
	align-items: baseline;
	padding: 0.25rem 0.5rem;
}

.row {
	width: 100%;
	height: auto;
	border: 0;
	border-radius: var(--radius);
	background-color: transparent;
	font-size: 0.8125rem;
	text-align: left;
	white-space: normal;
	overflow-wrap: anywhere;
}

button.row:hover {
	background-color: var(--panel-hover);
}

.current .row {
	background-color: color-mix(in srgb, var(--accent) 16%, transparent);
}

.current button.row:hover {
	background-color: color-mix(in srgb, var(--accent) 26%, transparent);
}

.current .name {
	font-weight: 600;
}

.number {
	color: var(--muted);
	font-variant-numeric: tabular-nums;
	text-align: right;
}

.member .name {
	padding-left: 0.75rem;
}

.missing {
	width: 0.8125rem;
	height: 0.8125rem;
	margin-left: 0.125rem;
	color: var(--warning);
	vertical-align: -0.125rem;
}

.effects {
	grid-column: 2 / -1;
	font-size: 0.75rem;
}

.effects::first-letter {
	text-transform: uppercase;
}

.member .effects {
	padding-left: 0.75rem;
}
</style>

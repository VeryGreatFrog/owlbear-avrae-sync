<script setup lang="ts">
import IconWarning from "~icons/lucide/triangle-alert";
import tokenManager from "../managers/TokenManager";
</script>

<template>
	<section v-if="tokenManager.isShortened" class="notice" role="status">
		<h2><IconWarning /> Avrae shortened the initiative</h2>
		<p v-if="tokenManager.shortened.notesHidden">
			The message got too long, so AC, effects and notes are left out for everyone. Tokens keep their last known AC and conditions, and new ones won't show up. Health and turns are still up to date.
		</p>
		<p v-for="group in tokenManager.shortened.groups" :key="group.name">
			<strong>{{ group.name }}</strong> is shown as one line, because it has more than 7 combatants.
			<template v-if="group.known > 0">
				Tokens of {{ group.known }} of its {{ group.size }} combatants keep their last known health, marked with "?", and conditions.
			</template>
			<template v-else>
				The names and health of its {{ group.size }} combatants are unknown.
			</template>
			The turn still works<template v-if="group.known < group.size">, also for tokens that you link to {{ group.name }} under Name Links</template>.
		</p>
		<p v-if="tokenManager.shortened.nearlyFull">
			The message is almost at Discord's limit. If it gets longer, Avrae can't update it and the tokens stop changing. Remove combatants that are no longer needed.
		</p>
	</section>
</template>

<style scoped>
.notice {
	display: grid;
	gap: .375rem;
	background-color: color-mix(in srgb, var(--warning) 10%, transparent);
	font-size: .8125rem;
	overflow-wrap: anywhere;
}

h2 {
	display: flex;
	align-items: center;
	gap: .4rem;
	color: var(--warning);

	svg {
		flex: none;
	}
}
</style>

<script setup lang="ts">
import type { HealthDisplay } from "../managers/ChannelConnection";
import room from "../managers/ChannelConnection";

const options: { value: HealthDisplay; label: string }[] = [
	{ value: "words", label: "Health bar with words" },
	{ value: "bar", label: "Only the health bar" },
	{ value: "none", label: "Nothing" }
];

const onSelect = async (event: Event) => {
	const select = event.target as HTMLSelectElement;
	try {
		await room.setMonsterHealth(select.value as HealthDisplay);
	}
	finally {
		// Show what is really used when it could not be saved
		select.value = room.monsterHealth;
	}
};
</script>

<template>
	<section class="monster-health">
		<label>
			<h2>Monster health display type</h2>
			<select :value="room.monsterHealth" @change="onSelect">
				<option v-for="{ value, label } in options" :key="value" :value="value">
					{{ label }}
				</option>
			</select>
		</label>
		<p v-if="room.monsterHealth !== 'words'" class="muted">
			Tokens look the same for you. You still see all health in the initiative list below. Players can also read it in Avrae's message in Discord.
		</p>
	</section>
</template>

<style scoped>
.monster-health {
	display: grid;
	gap: 0.375rem;
}

label {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 0.375rem 0.5rem;

	h2 {
		margin-right: auto;
	}
}
</style>

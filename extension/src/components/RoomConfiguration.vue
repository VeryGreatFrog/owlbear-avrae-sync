<script setup lang="ts">
import type { EffectDisplay, HealthDisplay } from "../managers/room/RoomSettings";
import room from "../managers/room/RoomSettings";

const healthOptions: { value: HealthDisplay; label: string }[] = [
	{ value: "words", label: "Health bar with words" },
	{ value: "bar", label: "Only the health bar" },
	{ value: "none", label: "Nothing" }
];

const effectOptions: { value: EffectDisplay; label: string }[] = [
	{ value: "all", label: "All effects" },
	{ value: "icons", label: "Only icons" },
	{ value: "shortest", label: "Only 3 icons, conditions first" },
	{ value: "none", label: "No effects" }
];

/** Save what was chosen in a list, and show what is really used when that fails */
const onSelect = async (event: Event, save: (value: string) => Promise<void>, getSaved: () => string) => {
	const select = event.target as HTMLSelectElement;
	try {
		await save(select.value);
	}
	finally {
		select.value = getSaved();
	}
};

/** The same for a switch */
const onSwitch = async (event: Event, save: (isOn: boolean) => Promise<void>, getSaved: () => boolean) => {
	const checkbox = event.target as HTMLInputElement;
	try {
		await save(checkbox.checked);
	}
	finally {
		checkbox.checked = getSaved();
	}
};

const onMovement = async (event: Event) => onSwitch(event, async isOn => room.setMovementTracking(isOn), () => room.tracksMovement);
const onHealth = async (event: Event) => onSelect(event, async value => room.setMonsterHealth(value as HealthDisplay), () => room.monsterHealth);
const onEffects = async (event: Event) => onSelect(event, async value => room.setEffectDisplay(value as EffectDisplay), () => room.effectDisplay);
const onDurations = async (event: Event) => onSwitch(event, async isOn => room.setDurationHiding(isOn), () => room.hidesDurations);
</script>

<template>
	<section class="configuration">
		<h2>Configuration</h2>
		<label title="Show how far the current token has moved, for everyone in this room">
			Track movement
			<input type="checkbox" role="switch" :checked="room.tracksMovement" @change="onMovement">
		</label>
		<label>
			Monster health display type
			<select :value="room.monsterHealth" @change="onHealth">
				<option v-for="{ value, label } in healthOptions" :key="value" :value="value">
					{{ label }}
				</option>
			</select>
		</label>
		<p v-if="room.monsterHealth !== 'words'" class="muted">
			Tokens look the same for you. You still see all health in the initiative list below. Players can also read it in Avrae's message in Discord.
		</p>
		<label>
			Effect display type
			<select :value="room.effectDisplay" @change="onEffects">
				<option v-for="{ value, label } in effectOptions" :key="value" :value="value">
					{{ label }}
				</option>
			</select>
		</label>
		<label v-if="room.effectDisplay !== 'none'">
			Hide effect durations
			<input type="checkbox" role="switch" :checked="room.hidesDurations" @change="onDurations">
		</label>
		<p v-if="room.effectDisplay !== 'all' || room.hidesDurations" class="muted">
			Right-click a token to see all its effects and durations.
		</p>
	</section>
</template>

<style scoped>
.configuration {
	display: grid;
	gap: 0.5rem;
}

label {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: 0.375rem 0.5rem;
	font-size: 0.8125rem;
}
</style>

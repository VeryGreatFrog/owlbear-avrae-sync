<script setup lang="ts">
import IconWarning from "~icons/lucide/triangle-alert";
import { failures } from "../managers/room/Failures";
</script>

<template>
	<section v-if="failures.parts.length > 0" class="notice" role="alert">
		<h2><IconWarning /> Not everything started</h2>
		<p>These parts don't work now: {{ failures.parts.join(", ") }}. Reload the room to try again.</p>
	</section>
</template>

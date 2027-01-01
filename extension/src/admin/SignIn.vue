<script setup lang="ts">
import type { AdminSignedOut } from "../types";
import { redirectUri } from "./signIn";

defineProps<{
	signedOut?: AdminSignedOut;
	/** What went wrong with the last attempt, or empty */
	problem: string;
}>();
defineEmits<{ signIn: [] }>();
</script>

<template>
	<section class="sign-in">
		<template v-if="signedOut?.hasSecret">
			<button type="button" @click="$emit('signIn')">
				Sign in with Discord
			</button>
			<p class="muted">
				Only the owner of the bot can see this page.
			</p>
		</template>
		<template v-else>
			<h2>Set up signing in</h2>
			<p>
				Open your application in the <a :href="`https://discord.com/developers/applications/${signedOut?.clientId ?? ''}`" target="_blank">Discord developer portal</a>, and go to <b>OAuth2</b>.
			</p>
			<ol>
				<li>Under <b>Redirects</b>, add <code>{{ redirectUri }}</code> and save.</li>
				<li>Copy the <b>Client Secret</b> to <code>DISCORD_CLIENT_SECRET</code> in <code>backend/.env</code>, and restart the backend.</li>
			</ol>
		</template>
		<p v-if="problem !== ''" class="wrong" role="alert">
			{{ problem }}
		</p>
	</section>
</template>

<style scoped>
.sign-in {
	width: 100%;
	max-width: 32rem;
	margin: 3rem auto;

	a {
		color: var(--accent);
	}

	ol {
		display: grid;
		gap: 0.5rem;
		margin: 0;
		padding-left: 1.25rem;
	}

	code {
		overflow-wrap: anywhere;
	}
}
</style>

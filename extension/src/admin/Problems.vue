<script setup lang="ts">
import type { AdminProblem } from "../types";
import { ref } from "vue";
import { countOf } from "../text";
import { formatTime } from "./format";

const { sendTest } = defineProps<{
	problems: AdminProblem[];
	/** Let the bot send a message to who is signed in. Returns whether that worked. */
	sendTest: () => Promise<boolean>;
}>();
defineEmits<{ remove: [key: string] }>();

const testState = ref<"" | "sending" | "sent" | "failed">("");
const testTexts = { "": "", "sending": "Sending…", "sent": "Sent. Look at your direct messages in Discord.", "failed": "That did not work. Check in Discord that you share a server with the bot and allow direct messages from its members." };
const test = async () => {
	testState.value = "sending";
	testState.value = await sendTest() ? "sent" : "failed";
};

const describeProblem = ({ source, count: times, firstAt, lastAt }: AdminProblem) => [
	source === "backend" ? "Backend" : "Extension",
	countOf(times, "time"),
	`last ${formatTime(lastAt)}`,
	...times > 1 ? [`first ${formatTime(firstAt)}`] : []
].join(", ");
</script>

<template>
	<section>
		<h2>Problems in the last 30 days</h2>
		<p class="muted">
			The bot sends you a direct message about new problems, and about outages of more than 3 minutes.
		</p>
		<p class="test">
			<button type="button" :disabled="testState === 'sending'" @click="test()">
				Send me a test message
			</button>
			<span role="status">{{ testTexts[testState] }}</span>
		</p>
		<p v-if="problems.length === 0" class="muted">
			Nothing went wrong.
		</p>
		<ul v-else class="problems">
			<li v-for="entry in problems" :key="entry.key">
				<div>
					<p class="message">
						{{ entry.message }}
					</p>
					<p class="muted">
						{{ describeProblem(entry) }}
					</p>
					<details v-if="entry.detail !== ''">
						<summary>Details</summary>
						<pre>{{ entry.detail }}</pre>
					</details>
				</div>
				<button type="button" class="quiet" title="Remove it from this list until it happens again" @click="$emit('remove', entry.key)">
					Clear
				</button>
			</li>
		</ul>
	</section>
</template>

<style scoped>
.test {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 0.5rem 0.75rem;
}

.problems {
	margin: 0;
	padding: 0;
	list-style: none;

	li {
		display: flex;
		align-items: flex-start;
		gap: 0.75rem;
		padding: 0.625rem 0;
		border-top: 1px solid var(--line);
	}

	li > div {
		flex: 1;
		min-width: 0;
	}

	.message {
		overflow-wrap: anywhere;
	}

	pre {
		max-height: 20rem;
		margin: 0.375rem 0 0;
		padding: 0.625rem;
		border-radius: var(--radius);
		overflow: auto;
		background-color: var(--panel);
		font-size: 0.75rem;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
}
</style>

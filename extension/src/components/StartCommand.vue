<script setup lang="ts">
import { computed, ref } from "vue";
import IconCopied from "~icons/lucide/check";
import IconCopy from "~icons/lucide/copy";
import IconWarning from "~icons/lucide/triangle-alert";
import { copyText } from "../helper";

const props = defineProps<{
	/** The command for Avrae which adds "!start" */
	alias: string;
	/** The channels with a combat which was started without it */
	unreadable: string[];
	/** Whether a combat is followed, so that this only has to be there for the next one */
	isFollowing: boolean;
}>();

const copyResult = ref<"copied" | "failed">();
const channels = computed(() => props.unreadable.join(", "));

const copyAlias = async () => {
	copyResult.value = await copyText(props.alias) ? "copied" : "failed";
};
</script>

<template>
	<component :is="isFollowing ? 'details' : 'section'" class="start" :class="{ notice: !isFollowing }" :role="isFollowing ? undefined : 'alert'">
		<summary v-if="isFollowing" class="muted">
			Always start a combat with <code>!start</code>, not <code>!init begin</code>
		</summary>
		<template v-else-if="unreadable.length > 0">
			<h2><IconWarning /> This combat was not started with !start</h2>
			<p>
				<strong>Initiative Leap can't read the combat in {{ channels }}.</strong> To fix it, type <code>!start</code> in that channel, and then change something, for example with <code>!init next</code>.
			</p>
		</template>
		<template v-else>
			<h2><IconWarning /> Start every combat with !start</h2>
			<p>
				<strong><code>!init begin</code> does not work.</strong> Initiative Leap can't see a combat that was started with it.
			</p>
		</template>
		<p>
			Avrae doesn't know <code>!start</code> yet? Paste this once in your Discord server:
		</p>
		<div class="alias">
			<pre tabindex="0" aria-label="The command that adds !start to Avrae">{{ alias }}</pre>
			<button type="button" @click="copyAlias()">
				<component :is="copyResult === 'copied' ? IconCopied : IconCopy" /> {{ copyResult === "copied" ? "Copied" : "Copy" }}
			</button>
		</div>
		<p v-if="copyResult === 'failed'" role="status">
			Your browser did not allow that. Select the text and copy it yourself.
		</p>
		<p class="muted">
			This needs Administrator, or a role named Server Aliaser or Dragonspeaker. Without those, change <code>!servalias</code> to <code>!alias</code> to add it only for yourself.
		</p>
		<p v-if="unreadable.length === 0" class="muted">
			Already started without it? Type <code>!start</code> in that channel, and then change something, for example with <code>!init next</code>.
		</p>
	</component>
</template>

<style scoped>
.start {
	font-size: 0.8125rem;
	overflow-wrap: anywhere;
}

details[open] > * + * {
	margin-top: 0.375rem;
}

summary {
	cursor: pointer;
}

code {
	color: var(--text);
	font-weight: 600;
	white-space: nowrap;
}

.alias {
	display: grid;
	gap: 0.375rem;
}

pre {
	margin: 0;
	padding: 0.5rem;
	border: 1px solid var(--line);
	border-radius: var(--radius);
	background-color: var(--panel);
	font-size: 0.75rem;
	white-space: pre-wrap;
	user-select: all;
}
</style>

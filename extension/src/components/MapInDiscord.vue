<script setup lang="ts">
import { ref, watch } from "vue";
import IconLink from "~icons/lucide/link";
import IconPreview from "~icons/lucide/eye";
import IconPost from "~icons/lucide/send";
import IconStart from "~icons/lucide/play";
import IconStop from "~icons/lucide/square";
import room from "../managers/ChannelConnection";
import mapPicture from "../managers/MapPicture";

const code = ref("");
const linkProblem = ref("");
const isLinking = ref(false);

const link = async () => {
	isLinking.value = true;
	linkProblem.value = await mapPicture.link(code.value);
	if (linkProblem.value === "")
		code.value = "";
	isLinking.value = false;
};
watch(() => room.channelId, () => {
	linkProblem.value = "";
});
</script>

<template>
	<section v-if="room.channelId !== ''" class="map">
		<h2>Map in Discord</h2>
		<template v-if="mapPicture.token === ''">
			<p class="muted">
				Post a picture of the map in the channel at every turn, for players without Owlbear. Type <code>/map link</code> there to get a code.
				<a href="/help.html#map" target="_blank">How it works</a>
			</p>
			<form class="row" @submit.prevent="link">
				<input v-model.trim="code" type="text" placeholder="Enter the code" aria-label="Code from Discord" autocomplete="off" maxlength="12" required>
				<button type="submit" :disabled="isLinking">
					<IconLink /> Link
				</button>
			</form>
			<p v-if="linkProblem" class="problem" role="alert">
				{{ linkProblem }}
			</p>
		</template>
		<template v-else>
			<p class="muted">
				<template v-if="mapPicture.isOn">
					A new picture is posted at every turn and a few seconds after tokens move, as long as you have this room open.
				</template>
				<template v-else>
					Not posting. Preview the picture first and check that it shows no more than your players see.
				</template>
				<template v-if="mapPicture.lastPostedMs">
					Last posted: {{ new Date(mapPicture.lastPostedMs).toLocaleTimeString() }}
				</template>
			</p>
			<p v-if="mapPicture.problem" class="problem" role="status">
				{{ mapPicture.problem }}
			</p>
			<a v-for="(url, index) in mapPicture.previewUrls" :key="url" :href="url" target="_blank" title="Open the full picture">
				<img :src="url" :alt="index === 0 ? 'Preview of the map for Discord' : 'Preview of the close-up for Discord'">
			</a>
			<div v-if="mapPicture.previewDistances" class="distances">
				Distance from {{ mapPicture.previewDistances.from || "the current turn" }}:
				<ul>
					<li v-for="({ name, distance }, index) in mapPicture.previewDistances.to" :key="index">
						<strong>{{ distance }}</strong> {{ name }}
					</li>
				</ul>
			</div>
			<label class="option">
				<input type="checkbox" :checked="mapPicture.hasCloseUp" :disabled="mapPicture.isBusy" @change="mapPicture.setCloseUp(($event.target as HTMLInputElement).checked)">
				Add a close-up when tokens are small on the map
			</label>
			<div class="row">
				<button type="button" :disabled="mapPicture.isBusy" @click="mapPicture.preview()">
					<IconPreview /> Preview
				</button>
				<button v-if="mapPicture.isOn" type="button" :disabled="mapPicture.isBusy" @click="mapPicture.post()">
					<IconPost /> Post now
				</button>
				<button v-if="mapPicture.isOn" type="button" @click="mapPicture.stop()">
					<IconStop /> Stop
				</button>
				<button v-else type="button" :disabled="mapPicture.isBusy || mapPicture.previewUrls.length === 0" @click="mapPicture.start()">
					<IconStart /> Start posting
				</button>
			</div>
			<button type="button" class="quiet" @click="mapPicture.unlink()">
				Unlink this channel
			</button>
		</template>
	</section>
</template>

<style scoped>
.map {
	display: grid;
	gap: .5rem;
}

.row {
	display: flex;
	flex-wrap: wrap;
	gap: .5rem;

	> * {
		flex: 1 1 auto;
	}
}

.option {
	display: flex;
	align-items: center;
	gap: .5rem;
	font-size: .8125rem;
	cursor: pointer;

	input {
		flex: none;
		width: 1rem;
		height: 1rem;
		margin: 0;
		accent-color: var(--accent);
	}
}

.distances {
	font-size: .8125rem;
	overflow-wrap: anywhere;

	ul {
		max-height: 8rem;
		margin: .25rem 0 0;
		padding-left: 1.25rem;
		overflow-y: auto;
	}
}

.problem {
	color: var(--warning);
	font-size: .8125rem;
}

a {
	color: var(--accent);
}

img {
	display: block;
	width: 100%;
	max-height: 16rem;
	border: 1px solid var(--line);
	border-radius: var(--radius);
	object-fit: contain;
}

.quiet {
	justify-self: start;
}
</style>

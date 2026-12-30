<script setup lang="ts">
import { ref, watch } from "vue";
import IconPreview from "~icons/lucide/eye";
import IconLink from "~icons/lucide/link";
import IconStart from "~icons/lucide/play";
import IconPost from "~icons/lucide/send";
import IconStop from "~icons/lucide/square";
import room from "../managers/ChannelConnection";
import mapPicture from "../managers/map/MapPicture";

const code = ref("");
const linkProblem = ref("");
const isLinking = ref(false);

const address = ref("");
const addressProblem = ref("");
const isEditingAddress = ref(false);

const link = async () => {
	isLinking.value = true;
	linkProblem.value = await mapPicture.link(code.value);
	if (linkProblem.value === "")
		code.value = "";
	isLinking.value = false;
};
const saveAddress = async () => {
	addressProblem.value = await mapPicture.setRoomUrl(address.value);
	if (addressProblem.value !== "")
		return;
	address.value = "";
	isEditingAddress.value = false;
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
				Show a picture of the map in the channel, for players without Owlbear. Type <code>/map link</code> there to get a code.
				<a href="/help.html#map" target="_blank">How it works</a>
			</p>
			<form class="row" @submit.prevent="link">
				<input v-model.trim="code" type="text" placeholder="Enter the code" aria-label="Code from Discord" autocomplete="off" maxlength="12" required>
				<button type="submit" :disabled="isLinking">
					<IconLink /> Link
				</button>
			</form>
			<!-- The link can also stop working by itself, which only the map picture knows -->
			<p v-if="linkProblem || mapPicture.problem" class="problem" role="alert">
				{{ linkProblem || mapPicture.problem }}
			</p>
		</template>
		<template v-else>
			<p class="muted">
				<template v-if="mapPicture.isOn && !mapPicture.isAutomatic">
					Anyone in the channel can type <code>/map show</code> to get the current map, or <code>/map me</code> for the map around their own character. Keep this room open for that.
				</template>
				<template v-else-if="mapPicture.isOn">
					A new picture is posted at every turn and a few seconds after tokens move, as long as you have this room open.
				</template>
				<template v-else>
					Not sharing. Preview the picture first and check that it shows no more than your players see.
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
			<fieldset>
				<legend>Post the map</legend>
				<label class="option">
					<input type="radio" name="map-mode" :checked="mapPicture.isAutomatic" @change="mapPicture.setAutomatic(true)">
					Automatically, at every turn and move
				</label>
				<label class="option">
					<input type="radio" name="map-mode" :checked="!mapPicture.isAutomatic" @change="mapPicture.setAutomatic(false)">
					<span>Only when someone types <code>/map show</code></span>
				</label>
			</fieldset>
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
					<IconStart /> Start
				</button>
			</div>
			<p v-if="mapPicture.roomUrl !== '' && !isEditingAddress" class="muted">
				Posts have a <a :href="mapPicture.roomUrl" target="_blank">link to this room</a>. Anyone who can read the channel can use it.
				<button type="button" class="quiet" @click="isEditingAddress = true">
					Change
				</button>
			</p>
			<template v-else>
				<p class="muted">
					To add a link to this room to every post, copy the address from your browser and paste it here once.
				</p>
				<form class="row" @submit.prevent="saveAddress">
					<input v-model.trim="address" type="text" placeholder="https://www.owlbear.rodeo/room/..." aria-label="Address of this room" autocomplete="off" required>
					<button type="submit">
						<IconLink /> Save
					</button>
				</form>
				<p v-if="addressProblem" class="problem" role="alert">
					{{ addressProblem }}
				</p>
			</template>
			<button type="button" class="quiet" @click="mapPicture.unlink()">
				Unlink this channel
			</button>
		</template>
	</section>
</template>

<style scoped>
.map {
	display: grid;
	gap: 0.5rem;
}

.row {
	display: flex;
	flex-wrap: wrap;
	gap: 0.5rem;

	> * {
		flex: 1 1 auto;
	}
}

fieldset {
	display: grid;
	gap: 0.375rem;
	min-width: 0;
	margin: 0;
	padding: 0;
	border: 0;
}

legend {
	margin-bottom: 0.375rem;
	padding: 0;
	font-size: 0.8125rem;
	font-weight: 600;
}

.option {
	display: flex;
	align-items: center;
	gap: 0.5rem;
	font-size: 0.8125rem;
	cursor: pointer;
}

.distances {
	font-size: 0.8125rem;
	overflow-wrap: anywhere;

	ul {
		max-height: 8rem;
		margin: 0.25rem 0 0;
		padding-left: 1.25rem;
		overflow-y: auto;
	}
}

.problem {
	color: var(--warning);
	font-size: 0.8125rem;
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

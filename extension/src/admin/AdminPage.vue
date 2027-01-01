<script setup lang="ts">
import { computed } from "vue";
import IconSignOut from "~icons/lucide/log-out";
import IconRefresh from "~icons/lucide/refresh-cw";
import IconWarning from "~icons/lucide/triangle-alert";
import { countOf } from "../text";
import FeatureUse from "./FeatureUse.vue";
import { formatTime } from "./format";
import Growth from "./Growth.vue";
import { listServers } from "./listServers";
import Problems from "./Problems.vue";
import Servers from "./Servers.vue";
import SignIn from "./SignIn.vue";
import { useOverview } from "./useOverview";

const { view, overview, signedOut, loadedAt, problem, load, signIn, signOut, sendTest, removeProblem } = useOverview();

const dependencies = { database: "the database", discord: "Discord" };

const servers = computed(() => overview.value?.servers && listServers(overview.value.servers));

/** What is wrong right now, next to what went wrong before */
const current = computed(() => {
	const troubled = servers.value?.filter(({ problems }) => problems.length > 0).length ?? 0;
	return [
		...overview.value?.outages.map(outage => `The backend can't reach ${dependencies[outage]}.`) ?? [],
		...troubled > 0 ? [`${countOf(troubled, "server has", "servers have")} a problem, see the list of servers.`] : []
	];
});

const tiles = computed(() => {
	const rooms = overview.value?.rooms;
	const combats = servers.value?.every(server => server.combats !== undefined)
		? servers.value.reduce((sum, server) => sum + (server.combats ?? 0), 0)
		: undefined;
	return [
		{ label: "Servers with the bot", value: servers.value?.length, note: "Discord servers it is in now" },
		{ label: "Rooms with the extension", value: rooms?.lastMonth, note: "Opened in the last 30 days" },
		{ label: "Rooms open now", value: rooms?.openNow, note: "With at least one person in them" },
		{ label: "Running combats", value: combats, note: "Not ended, as far as known" }
	];
});
</script>

<template>
	<header>
		<img src="/icons/favicon.svg" alt="" width="28" height="28">
		<h1>Initiative Leap admin</h1>
		<div v-if="view === 'overview'" class="actions">
			<span class="muted">{{ formatTime(loadedAt) }}</span>
			<button type="button" @click="load()">
				<IconRefresh /> Refresh
			</button>
			<button type="button" @click="signOut()">
				<IconSignOut /> Sign out
			</button>
		</div>
	</header>

	<main>
		<p v-if="problem !== '' && view !== 'signedOut'" class="notice" role="alert">
			{{ problem }}
		</p>

		<p v-if="view === 'loading' && problem === ''" class="muted">
			Loading…
		</p>

		<SignIn v-else-if="view === 'signedOut'" :signed-out="signedOut" :problem="problem" @sign-in="signIn()" />

		<template v-else-if="overview">
			<section v-if="current.length > 0" class="notice" role="alert">
				<h2><IconWarning /> Wrong right now</h2>
				<p v-for="text in current" :key="text">
					{{ text }}
				</p>
			</section>
			<p v-else class="fine">
				The backend, the database and Discord all work. Running since {{ formatTime(overview.startedAt) }}.
			</p>

			<dl class="tiles">
				<div v-for="{ label, value, note } in tiles" :key="label">
					<dt>{{ label }}</dt>
					<dd class="value">
						{{ value?.toLocaleString() ?? "?" }}
					</dd>
					<dd class="muted">
						{{ note }}
					</dd>
				</div>
			</dl>

			<section>
				<h2>Rooms</h2>
				<p v-if="overview.rooms">
					Opened in the last day: <b>{{ overview.rooms.lastDay }}</b>, week: <b>{{ overview.rooms.lastWeek }}</b>,
					30 days: <b>{{ overview.rooms.lastMonth }}</b>, year: <b>{{ overview.rooms.lastYear }}</b>.
					Of those in the last 30 days, <b>{{ overview.rooms.connected }}</b> {{ overview.rooms.connected === 1 ? "is" : "are" }} connected to a Discord channel.
				</p>
				<p v-else>
					Not known while the database can't be reached.
				</p>
				<p class="muted">
					Owlbear doesn't say who installed an extension, so this counts rooms that were opened with it turned on.
				</p>
			</section>

			<Growth v-if="overview.rooms" :overview="overview" :loaded-at="loadedAt" />

			<FeatureUse v-if="overview.rooms && overview.features" :counts="overview.features" :connected-rooms="overview.rooms.connected" />

			<Problems :problems="overview.problems" :send-test="sendTest" @remove="removeProblem" />

			<Servers :servers="servers" />
		</template>
	</main>
</template>

<style scoped>
header,
main {
	max-width: 64rem;
	margin: 0 auto;
	padding: 1rem var(--gutter);
}

header {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 0.5rem;
}

.actions {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 0.5rem;
	margin-left: auto;
}

main {
	display: grid;
	/* Lets a wide table scroll instead of making the page wider */
	grid-template-columns: minmax(0, 1fr);
	gap: 1.75rem;
	padding-bottom: 3rem;
}

.notice {
	gap: 0.5rem;
	padding: 0.75rem var(--gutter);
	border-radius: var(--radius);
}

.fine {
	color: var(--success);
}

.tiles {
	display: grid;
	grid-template-columns: repeat(auto-fit, minmax(11rem, 1fr));
	gap: 0.75rem;
	margin: 0;

	div {
		padding: 0.75rem var(--gutter);
		border-radius: var(--radius);
		background-color: var(--panel);
	}

	dd {
		margin: 0;
	}

	.value {
		font-size: 1.75rem;
		font-weight: 600;
	}
}
</style>

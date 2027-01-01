<script setup lang="ts">
import type { AdminProblem, AdminServer, Feature } from "../types";
import { computed, ref } from "vue";
import IconSignOut from "~icons/lucide/log-out";
import IconRefresh from "~icons/lucide/refresh-cw";
import IconWarning from "~icons/lucide/triangle-alert";
import DayChart from "./DayChart.vue";
import { redirectUri } from "./signIn";
import { useOverview } from "./useOverview";

const { view, overview, signedOut, loadedAt, problem, load, signIn, signOut, sendTest, removeProblem } = useOverview();

const testState = ref<"" | "sending" | "sent" | "failed">("");
const testTexts = { "": "", "sending": "Sending…", "sent": "Sent. Look at your direct messages in Discord.", "failed": "That did not work. Check in Discord that you share a server with the bot and allow direct messages from its members." };
const test = async () => {
	testState.value = "sending";
	testState.value = await sendTest() ? "sent" : "failed";
};

const formatTime = (time: number) => new Date(time).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
const formatDate = (time: number) => time > 0 ? new Date(time).toLocaleDateString(undefined, { dateStyle: "medium" }) : "?";
const count = (amount: number, one: string, more = `${one}s`) => `${amount} ${amount === 1 ? one : more}`;

const describeProblem = ({ source, count: times, firstAt, lastAt }: AdminProblem) => [
	source === "backend" ? "Backend" : "Extension",
	count(times, "time"),
	`last ${formatTime(lastAt)}`,
	...times > 1 ? [`first ${formatTime(firstAt)}`] : []
].join(", ");

const dependencies = { database: "the database", discord: "Discord" };

const describeServer = ({ isAvailable, blockedChannels, unreadableChannels }: AdminServer) => [
	...isAvailable ? [] : ["Discord has an outage in this server."],
	...blockedChannels.map(name => `The bot has no access to ${name}, which has a combat.`),
	...unreadableChannels.map(name => `The combat in ${name} was started without !start, so the bot can't read it.`)
];

/** The servers with a problem first, then the ones with the most rooms */
const servers = computed(() => overview.value?.servers
	?.map(server => ({ ...server, problems: describeServer(server) }))
	.sort((a, b) => b.problems.length - a.problems.length || (b.rooms ?? 0) - (a.rooms ?? 0) || a.name.localeCompare(b.name)));

/** What is wrong right now, next to what went wrong before */
const current = computed(() => {
	const troubled = servers.value?.filter(({ problems }) => problems.length > 0).length ?? 0;
	return [
		...overview.value?.outages.map(outage => `The backend can't reach ${dependencies[outage]}.`) ?? [],
		...troubled > 0 ? [`${count(troubled, "server has", "servers have")} a problem, see the list of servers.`] : []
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

const dayMs = 24 * 60 * 60 * 1000;
// A chart of the first few days would look like there is nothing else
const minDays = 30;

/** Every day from the first one which was saved until now, also the ones which were not saved */
const days = computed(() => {
	const saved = new Map(overview.value?.days.map(entry => [entry.day, entry]));
	const today = Math.floor(loadedAt.value / dayMs) * dayMs;
	const amount = Math.max(minDays, Math.round((today - Math.min(today, ...saved.keys())) / dayMs) + 1);
	return Array.from({ length: amount }, (_, index) => {
		const day = today - (amount - 1 - index) * dayMs;
		return { day, servers: saved.get(day)?.servers, rooms: saved.get(day)?.rooms };
	});
});
const savedDays = computed(() => [...overview.value?.days ?? []].reverse());
const formatDay = (day: number) => new Date(day).toLocaleDateString(undefined, { dateStyle: "medium", timeZone: "UTC" });

const featureNames: Record<Feature, string> = {
	map: "Map posted in Discord",
	movement: "Movement shown",
	placeTokens: "Missing tokens placed",
	deleteDead: "Dead creatures deleted",
	copyTargets: "Targets copied",
	nameLinks: "Names linked",
	showTurn: "Current turn or a combatant shown"
};

/** With the one that is used in the most rooms first */
const features = computed(() => {
	const { rooms, features: counts } = overview.value ?? {};
	if (!rooms || !counts)
		return undefined;
	return (Object.keys(featureNames) as Feature[])
		.map(feature => ({ feature, name: featureNames[feature], rooms: counts[feature], share: Math.min(1, counts[feature] / Math.max(1, rooms.connected)) }))
		.sort((a, b) => b.rooms - a.rooms);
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

		<section v-else-if="view === 'signedOut'" class="sign-in">
			<template v-if="signedOut?.hasSecret">
				<button type="button" @click="signIn()">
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

			<section v-if="overview.rooms">
				<h2>Growth</h2>
				<div class="charts">
					<DayChart title="Servers with the bot" :days="days.map(({ day, servers: value }) => ({ day, value }))" />
					<DayChart title="Rooms opened per day" :days="days.map(({ day, rooms: value }) => ({ day, value }))" />
				</div>
				<details>
					<summary>Show as a table</summary>
					<div class="scroll">
						<table>
							<thead>
								<tr>
									<th>Day (UTC)</th>
									<th class="number">
										Servers
									</th>
									<th class="number">
										Rooms
									</th>
								</tr>
							</thead>
							<tbody>
								<tr v-for="{ day, servers: amount, rooms } in savedDays" :key="day">
									<td>{{ formatDay(day) }}</td>
									<td class="number">
										{{ amount ?? "?" }}
									</td>
									<td class="number">
										{{ rooms }}
									</td>
								</tr>
							</tbody>
						</table>
					</div>
				</details>
				<h3>Servers that added or removed the bot last</h3>
				<p v-if="overview.serverChanges.length === 0" class="muted">
					None yet.
				</p>
				<ul v-else class="changes">
					<li v-for="{ name, isAdded, at } in overview.serverChanges" :key="`${name} ${isAdded} ${at}`">
						<span>{{ isAdded ? "Added" : "Removed" }}</span> {{ name }} <span class="muted">{{ formatTime(at) }}</span>
					</li>
				</ul>
			</section>

			<section v-if="features">
				<h2>What is used</h2>
				<p class="muted">
					In how many rooms in the last 30 days. The bars compare that with the {{ count(overview.rooms?.connected ?? 0, "room") }} connected to a Discord channel.
				</p>
				<ul class="features">
					<li v-for="{ feature, name, rooms, share } in features" :key="feature">
						<span>{{ name }}</span>
						<span class="bar"><i :style="{ width: `${share * 100}%` }" /></span>
						<span class="number">{{ rooms }}</span>
					</li>
				</ul>
			</section>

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
				<p v-if="overview.problems.length === 0" class="muted">
					Nothing went wrong.
				</p>
				<ul v-else class="problems">
					<li v-for="entry in overview.problems" :key="entry.key">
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
						<button type="button" class="quiet" title="Remove it from this list until it happens again" @click="removeProblem(entry.key)">
							Clear
						</button>
					</li>
				</ul>
			</section>

			<section>
				<h2>Servers</h2>
				<p v-if="!servers">
					Not known until the bot has logged in to Discord.
				</p>
				<p v-else-if="servers.length === 0" class="muted">
					The bot is not in any server.
				</p>
				<div v-else class="scroll">
					<table>
						<thead>
							<tr>
								<th>Server</th>
								<th class="number">
									Members
								</th>
								<th class="number">
									Rooms, 30 days
								</th>
								<th class="number">
									Combats
								</th>
								<th>Bot added</th>
							</tr>
						</thead>
						<tbody>
							<tr v-for="server in servers" :key="server.id">
								<td>
									{{ server.name || server.id }}
									<p v-for="text in server.problems" :key="text" class="wrong">
										{{ text }}
									</p>
								</td>
								<td class="number">
									{{ server.members.toLocaleString() }}
								</td>
								<td class="number">
									{{ server.rooms ?? "?" }}
								</td>
								<td class="number">
									{{ server.combats ?? "?" }}
								</td>
								<td class="date">
									{{ formatDate(server.joinedAt) }}
								</td>
							</tr>
						</tbody>
					</table>
				</div>
			</section>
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

section {
	display: grid;
	grid-template-columns: minmax(0, 1fr);
	gap: 0.5rem;
}

h2 {
	font-size: 1rem;
}

.notice {
	padding: 0.75rem var(--gutter);
	border-radius: var(--radius);
}

.fine {
	color: var(--success);
}

.wrong {
	color: var(--warning);
	font-size: 0.8125rem;
}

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

.charts {
	display: grid;
	grid-template-columns: repeat(auto-fit, minmax(min(100%, 20rem), 1fr));
	gap: 0.75rem;
}

summary {
	width: fit-content;
	color: var(--muted);
	font-size: 0.8125rem;
	cursor: pointer;
}

h3 {
	margin-top: 0.5rem;
}

.changes,
.features {
	display: grid;
	gap: 0.375rem;
	margin: 0;
	padding: 0;
	list-style: none;
}

.changes {
	max-height: 12rem;
	overflow-y: auto;
	overflow-wrap: anywhere;

	span:first-child {
		display: inline-block;
		width: 4.5rem;
		color: var(--muted);
	}
}

.features li {
	display: grid;
	grid-template-columns: minmax(8rem, 16rem) minmax(0, 1fr) 2.5rem;
	align-items: center;
	gap: 0.75rem;
}

.bar {
	height: 8px;
	border-radius: 4px;
	background-color: var(--panel);

	i {
		display: block;
		height: 100%;
		border-radius: 0 4px 4px 0;
		background-color: #8484e8;
	}
}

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

.scroll {
	overflow-x: auto;
}

table {
	width: 100%;
	border-collapse: collapse;
}

th,
td {
	padding: 0.5rem 0.75rem 0.5rem 0;
	border-top: 1px solid var(--line);
	text-align: left;
	vertical-align: top;
}

th {
	border-top: 0;
	color: var(--muted);
	font-size: 0.8125rem;
	font-weight: 500;
	white-space: nowrap;
}

.number {
	text-align: right;
	font-variant-numeric: tabular-nums;
}

.date {
	white-space: nowrap;
}

th:last-child,
td:last-child {
	padding-left: 1rem;
}
</style>

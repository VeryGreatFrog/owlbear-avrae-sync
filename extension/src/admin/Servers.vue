<script setup lang="ts">
import type { ListedServer } from "./listServers";
import { formatDate } from "./format";

defineProps<{
	/** Not set until the bot has logged in to Discord */
	servers?: ListedServer[];
}>();
</script>

<template>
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

<style scoped>
.date {
	white-space: nowrap;
}
</style>

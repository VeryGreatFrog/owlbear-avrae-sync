import type { GuildAnswer, GuildData, GuildProblem } from "../types";
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import room from "../managers/room/RoomSettings";
import { server, socket } from "../socket";

const answerTimeoutMs = 15_000;
const retryDelayMs = 10_000;

const askGuild = async (id: string): Promise<GuildAnswer> => {
	try {
		return await socket.timeout(answerTimeoutMs).emitWithAck("getChannels", id);
	}
	catch {
		return { status: "error", reason: "unknown" };
	}
};

/** What the backend knows about the connected Discord server, which is kept up to date */
export const useGuild = () => {
	const guildData = ref<GuildData>();
	/** Why the server could not be loaded, if so */
	const guildProblem = ref<GuildProblem>();
	/** Whether the bot has no access to the connected channel */
	const isBlocked = computed(() => guildData.value?.blockedChannels?.includes(room.channelId) ?? false);

	let retryTimer: ReturnType<typeof setTimeout> | undefined;
	let lastLoad = 0;

	const loadGuild = async () => {
		clearTimeout(retryTimer);
		const load = ++lastLoad;
		if (room.guildId === "") {
			guildData.value = undefined;
			guildProblem.value = undefined;
			return;
		}
		const answer = await askGuild(room.guildId);
		// The answer to an older question can arrive last
		if (load !== lastLoad)
			return;
		const problem = answer.status === "ok" ? undefined : answer.reason;
		guildProblem.value = problem;
		// Keep showing what was known during an outage. The channel stays connected without a combat, so that its next one is picked up.
		if (answer.status === "ok")
			guildData.value = answer.data;
		else if (problem === "unknownServer")
			guildData.value = undefined;
		// The server tells when the bot is added, but not when it can answer or read the channel again
		if (problem === undefined ? isBlocked.value : problem !== "unknownServer")
			retryTimer = setTimeout(() => void loadGuild(), retryDelayMs);
	};

	/** Connect another server */
	const setGuild = async (id: string) => {
		await room.setGuild(id);
		guildData.value = undefined;
		guildProblem.value = undefined;
		await loadGuild();
	};

	// An answer which was under way when the connection was lost never arrives
	watch(() => server.isWorking, isWorking => isWorking && void loadGuild());
	const onUpdateGuild = (id: string | null) => {
		if (id === room.guildId)
			void loadGuild();
	};
	onMounted(() => {
		socket.on("updateGuild", onUpdateGuild);
	});
	onUnmounted(() => {
		clearTimeout(retryTimer);
		socket.off("updateGuild", onUpdateGuild);
	});
	void loadGuild();

	return { guildData, guildProblem, isBlocked, setGuild };
};

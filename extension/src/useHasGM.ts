import type { Player } from "@owlbear-rodeo/sdk";
import OBR from "@owlbear-rodeo/sdk";
import { onMounted, onUnmounted, ref } from "vue";

/** Whether another player in the room is a GM. It is true until that is known. */
export const useHasGM = () => {
	const hasGM = ref(true);
	const update = (players: Player[]) => {
		hasGM.value = players.some(({ role }) => role === "GM");
	};
	let stopListening: (() => void) | undefined;
	onMounted(async () => {
		stopListening = OBR.party.onChange(update);
		update(await OBR.party.getPlayers());
	});
	onUnmounted(() => stopListening?.());
	return hasGM;
};

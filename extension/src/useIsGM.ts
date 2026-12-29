import OBR from "@owlbear-rodeo/sdk";
import { onMounted, onUnmounted, ref } from "vue";

/** Whether the current player is a GM, which can change while the extension is open */
export const useIsGM = () => {
	const isGM = ref(false);
	let stopListening: (() => void) | undefined;
	onMounted(async () => {
		stopListening = OBR.player.onChange((player) => {
			isGM.value = player.role === "GM";
		});
		isGM.value = await OBR.player.getRole() === "GM";
	});
	onUnmounted(() => stopListening?.());
	return isGM;
};

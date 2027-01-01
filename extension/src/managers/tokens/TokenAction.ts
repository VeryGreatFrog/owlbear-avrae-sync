import OBR from "@owlbear-rodeo/sdk";
import { isPlayerGM } from "../../helper";
import tokenManager from "../combat/TokenManager";

/**
 * Change the tokens in the scene for a GM who asked for it, but not while the tokens are being drawn.
 * It only runs one action at a time for the same state, which says whether its buttons can be used.
 */
export const runTokenAction = (state: { isBusy: boolean }, action: () => Promise<void>, errorMessage: string) => {
	if (state.isBusy)
		return;
	state.isBusy = true;
	tokenManager.queueUpdate(async () => {
		try {
			if (await isPlayerGM() && await OBR.scene.isReady())
				await action();
		}
		catch (error) {
			console.error(errorMessage, error);
			await OBR.notification.show(errorMessage, "ERROR");
		}
		finally {
			state.isBusy = false;
		}
	});
};

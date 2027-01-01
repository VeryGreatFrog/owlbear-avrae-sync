import OBR from "@owlbear-rodeo/sdk";
import { createApp } from "vue";
import App from "./App.vue";

import tokenManager from "./managers/combat/TokenManager.ts";
import mapPicture from "./managers/map/MapPicture.ts";
import { initEffectMenu } from "./managers/markers/EffectMenu.ts";
import { initMovement } from "./managers/movement/Movement.ts";
import { initUndoMenu } from "./managers/movement/MoveUndo.ts";
import { reportFailure, startPart } from "./managers/room/Failures.ts";
import { initFailureReports, initRoomReport } from "./managers/room/Reports.ts";
import room from "./managers/room/RoomSettings.ts";
import { initCopyTargets } from "./managers/tokens/CopyTargets.ts";
import { initDeadTokens } from "./managers/tokens/DeadTokens.ts";
import { initTokenPlacing } from "./managers/tokens/TokenPlacing.ts";
import "./style.css";
import "./socket.ts";

OBR.onReady(async () => {
	initFailureReports();
	await startPart("the connection of this room", async () => room.init());
	initRoomReport();
	await startPart("updating tokens", async () => tokenManager.init());
	await startPart("copying targets", initCopyTargets);
	await startPart("the effects in the menu of tokens", initEffectMenu);
	await startPart("movement", () => {
		initUndoMenu();
		initMovement();
	});
	await startPart("placing tokens", initTokenPlacing);
	await startPart("deleting dead creatures", initDeadTokens);
	await startPart("the map in Discord", () => mapPicture.init());

	const app = createApp(App);
	// This also catches what goes wrong after a click on a button
	app.config.errorHandler = reportFailure;
	app.mount("#app");
});

// Owlbear never answers when this page is opened by itself, which would leave it empty
if (!OBR.isAvailable)
	document.querySelector("#app")!.textContent = "Initiative Leap is an extension for Owlbear Rodeo. Open it from a room there.";

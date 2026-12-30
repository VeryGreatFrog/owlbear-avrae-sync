import OBR from "@owlbear-rodeo/sdk";
import { createApp } from "vue";

import App from "./App.vue";
import room from "./managers/ChannelConnection.ts";
import { initCopyTargets } from "./managers/CopyTargets.ts";
import mapPicture from "./managers/MapPicture.ts";
import { initMovement } from "./managers/Movement.ts";
import tokenManager from "./managers/TokenManager.ts";
import { initTokenPlacing } from "./managers/TokenPlacing.ts";
import "./style.css";
import "./socket.ts";

OBR.onReady(async () => {
	await room.init();
	await tokenManager.init();
	await initCopyTargets();
	initMovement();
	initTokenPlacing();
	mapPicture.init();
	createApp(App).mount("#app");
});

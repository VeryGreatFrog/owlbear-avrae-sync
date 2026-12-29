import OBR from "@owlbear-rodeo/sdk";
import { createApp } from "vue";

import App from "./App.vue";
import room from "./managers/ChannelConnection.ts";
import tokenManager from "./managers/TokenManager.ts";
import "./style.css";
import "./socket.ts";

OBR.onReady(async () => {
	await room.init();
	await tokenManager.init();
	createApp(App).mount("#app");
});

import type { Metadata } from "@owlbear-rodeo/sdk";
import OBR from "@owlbear-rodeo/sdk";

import { reactive } from "vue";
import { getPluginId } from "../helper";

export default reactive({
	// The discord channel ID this room is connected to
	channelId: "",
	// The discord guild ID this room is optionally connected to
	guildId: "",
	// The unix timestamp of the last received update
	lastUpdateMs: 0,
	async setChannel(id: string, acceptEmpty = false) {
		if (!acceptEmpty && id.length <= 16) {
			await OBR.notification.show("That is not a valid channel ID.");
		}

		const player = OBR.player;
		const isGM = await player.getRole() === "GM";

		if (!isGM)
			return;

		this.channelId = id;
		await OBR.room.setMetadata({ [getPluginId("roomSettings")]: { channelId: id, guildId: this.guildId } });
	},
	async setGuild(id: string, acceptEmpty = false) {
		if (!acceptEmpty && id.length <= 16) {
			await OBR.notification.show("That is not a valid guild ID.", "ERROR");
			return;
		}

		// Confirming the same server again should not disconnect its channel
		if (id === this.guildId)
			return;

		const player = OBR.player;
		const isGM = await player.getRole() === "GM";

		if (!isGM)
			return;

		this.guildId = id;
		this.channelId = "";
		await OBR.room.setMetadata({ [getPluginId("roomSettings")]: { guildId: id, channelId: "" } });
	},

	// Initialize effects for this ChannelConnection
	async init() {
		const load = (metadata: Metadata) => {
			const settings = metadata[getPluginId("roomSettings")] as any;
			this.channelId = settings?.channelId || "";
			this.guildId = settings?.guildId || "";
		};
		load(await OBR.room.getMetadata());
		// Follow the changes of a GM in everyone's extension
		OBR.room.onMetadataChange(load);
	},
});

import type { Metadata } from "@owlbear-rodeo/sdk";
import OBR from "@owlbear-rodeo/sdk";
import { reactive } from "vue";
import { getPluginId, isPlainObject, isPlayerGM } from "../helper";

const metadataKey = getPluginId("roomSettings");
const movementKey = getPluginId("tracksMovement");

/** What this room is connected to, which only a GM can change */
export default reactive({
	/** The ID of the Discord channel or thread, or empty without one */
	channelId: "",
	/** The ID of the Discord server, or empty without one */
	guildId: "",
	/** When the last update was received, as a unix timestamp */
	lastUpdateMs: 0,
	/** Whether the moves of the current turn are shown, which is on until a GM turns it off */
	tracksMovement: true,

	async setChannel(id: string) {
		if (!await isPlayerGM())
			return;
		this.channelId = id;
		await OBR.room.setMetadata({ [metadataKey]: { channelId: id, guildId: this.guildId } });
	},

	async setGuild(id: string) {
		// Confirming the same server again should not disconnect its channel
		if (id === this.guildId || !await isPlayerGM())
			return;
		this.guildId = id;
		this.channelId = "";
		await OBR.room.setMetadata({ [metadataKey]: { guildId: id, channelId: "" } });
	},

	async setMovementTracking(isOn: boolean) {
		if (!await isPlayerGM())
			return;
		this.tracksMovement = isOn;
		await OBR.room.setMetadata({ [movementKey]: isOn });
	},

	async init() {
		const load = (metadata: Metadata) => {
			const settings = metadata[metadataKey];
			const { channelId, guildId } = isPlainObject(settings) ? settings : {};
			this.channelId = typeof channelId === "string" ? channelId : "";
			this.guildId = typeof guildId === "string" ? guildId : "";
			this.tracksMovement = metadata[movementKey] !== false;
		};
		load(await OBR.room.getMetadata());
		// Follow the changes of a GM in everyone's extension
		OBR.room.onMetadataChange(load);
	}
});

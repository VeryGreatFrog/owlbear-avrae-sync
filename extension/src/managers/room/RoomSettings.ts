import type { Metadata } from "@owlbear-rodeo/sdk";
import OBR from "@owlbear-rodeo/sdk";
import { reactive } from "vue";
import { getPluginId, isPlainObject, isPlayerGM } from "../../helper";

const metadataKey = getPluginId("roomSettings");
const movementKey = getPluginId("tracksMovement");
const monsterHealthKey = getPluginId("monsterHealth");
const effectDisplayKey = getPluginId("effectDisplay");
const hidesDurationsKey = getPluginId("hidesEffectDurations");

/** What is shown of someone's health: the bar with the words or numbers of Avrae, only the bar, or nothing */
export type HealthDisplay = "words" | "bar" | "none";

const parseHealthDisplay = (value: unknown): HealthDisplay => value === "bar" || value === "none" ? value : "words";

/** Which effects are on the tokens: all, only those with an icon, the three most important of those, or none */
export type EffectDisplay = "all" | "icons" | "shortest" | "none";

const parseEffectDisplay = (value: unknown): EffectDisplay => value === "all" || value === "shortest" || value === "none" ? value : "icons";

/** The settings of this room, which only a GM can change */
export default reactive({
	/** The ID of the Discord channel or thread, or empty without one */
	channelId: "",
	/** The ID of the Discord server, or empty without one */
	guildId: "",
	/** When the last update was received, as a unix timestamp */
	lastUpdateMs: 0,
	/** Whether the moves of the current turn are shown, which is on until a GM turns it off */
	tracksMovement: true,
	/** What players see of the health of monsters */
	monsterHealth: parseHealthDisplay(undefined),
	/** Which effects are on the tokens */
	effectDisplay: parseEffectDisplay(undefined),
	/** Whether the time left is not on the effects, which is off until a GM turns it on */
	hidesDurations: false,

	async setChannel(id: string) {
		if (!await isPlayerGM())
			return;
		// Only show what everyone in the room gets, so save it first
		await OBR.room.setMetadata({ [metadataKey]: { channelId: id, guildId: this.guildId } });
		this.channelId = id;
	},

	async setGuild(id: string) {
		// Confirming the same server again should not disconnect its channel
		if (id === this.guildId || !await isPlayerGM())
			return;
		await OBR.room.setMetadata({ [metadataKey]: { guildId: id, channelId: "" } });
		this.guildId = id;
		this.channelId = "";
	},

	async setMovementTracking(isOn: boolean) {
		if (!await isPlayerGM())
			return;
		await OBR.room.setMetadata({ [movementKey]: isOn });
		this.tracksMovement = isOn;
	},

	async setMonsterHealth(display: HealthDisplay) {
		if (!await isPlayerGM())
			return;
		await OBR.room.setMetadata({ [monsterHealthKey]: display });
		this.monsterHealth = display;
	},

	async setEffectDisplay(display: EffectDisplay) {
		if (!await isPlayerGM())
			return;
		await OBR.room.setMetadata({ [effectDisplayKey]: display });
		this.effectDisplay = display;
	},

	async setDurationHiding(isOn: boolean) {
		if (!await isPlayerGM())
			return;
		await OBR.room.setMetadata({ [hidesDurationsKey]: isOn });
		this.hidesDurations = isOn;
	},

	async init() {
		const load = (metadata: Metadata) => {
			const settings = metadata[metadataKey];
			const { channelId, guildId } = isPlainObject(settings) ? settings : {};
			this.channelId = typeof channelId === "string" ? channelId : "";
			this.guildId = typeof guildId === "string" ? guildId : "";
			this.tracksMovement = metadata[movementKey] !== false;
			this.monsterHealth = parseHealthDisplay(metadata[monsterHealthKey]);
			this.effectDisplay = parseEffectDisplay(metadata[effectDisplayKey]);
			this.hidesDurations = metadata[hidesDurationsKey] === true;
		};
		load(await OBR.room.getMetadata());
		// Follow the changes of a GM in everyone's extension
		OBR.room.onMetadataChange(load);
	}
});

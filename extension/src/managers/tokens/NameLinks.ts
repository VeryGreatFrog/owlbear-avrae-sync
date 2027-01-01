import type { Image } from "@owlbear-rodeo/sdk";
import OBR from "@owlbear-rodeo/sdk";
import { reactive } from "vue";
import { getPluginId, isPlainObject, isPlayerGM } from "../../helper";
import { noteUse } from "../room/Uses";
import { getTokenName } from "./Tokens";

const metadataKey = getPluginId("nameLinks");

export const normalizeName = (name: string) => name.toLowerCase().replaceAll(" ", "");

const parseLinks = (value: unknown): Record<string, string> => {
	if (!isPlainObject(value))
		return {};
	return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
};

// Avrae combatant name -> Owlbear token name. Stored in the room, so it is shared by all scenes.
const noLinks: Record<string, string> = {};

export default reactive({
	links: noLinks,

	/** Find which combatant a token belongs to. A manual link takes priority over a matching name. */
	findCombatantName(item: Image, combatantNames: string[]): string | undefined {
		return this.findMatch(getTokenName(item), item.text.plainText, combatantNames);
	},

	/** The same, for a token of which only the name and label are known */
	findMatch(tokenName: string, tokenLabel: string, combatantNames: string[]): string | undefined {
		const linkName = normalizeName(tokenName);
		const linked = combatantNames.find(name => this.links[name] !== undefined && normalizeName(this.links[name]) === linkName);
		if (linked !== undefined)
			return linked;

		const label = normalizeName(tokenLabel);
		return combatantNames.find(name => this.links[name] === undefined && normalizeName(name) === label);
	},

	/** Link a combatant to a token name. An empty token name removes the link. */
	async setLink(combatantName: string, tokenName: string) {
		if (!await isPlayerGM())
			return;

		// A token can only show one combatant, so take over the token name if another combatant was linked to it
		const otherLinks = Object.entries(this.links)
			.filter(([name, target]) => name !== combatantName && normalizeName(target) !== normalizeName(tokenName));
		const links = Object.fromEntries(otherLinks);
		if (tokenName !== "")
			links[combatantName] = tokenName;

		try {
			await OBR.room.setMetadata({ [metadataKey]: links });
			this.links = links;
			if (tokenName !== "")
				noteUse("nameLinks");
		}
		catch (error) {
			console.error("Could not save the name links", error);
			await OBR.notification.show("Could not save this link.", "ERROR");
		}
	},

	async init() {
		this.links = parseLinks((await OBR.room.getMetadata())[metadataKey]);
		OBR.room.onMetadataChange((metadata) => {
			this.links = parseLinks(metadata[metadataKey]);
		});
	}
});

import type { Image, Item } from "@owlbear-rodeo/sdk";
import OBR, { isImage } from "@owlbear-rodeo/sdk";

import { getPluginId } from "../helper";
import nameLinks, { getTokenName } from "./NameLinks";
import tokenManager from "./TokenManager";

/** Avrae reads what is between quotes as one name, in which a quote needs a backslash */
const toArgument = (name: string) => `-t "${name.replaceAll("\"", "\\\"")}"`;

/** Whether the text was copied. Browsers can refuse this, as the click was outside of the extension. */
const copy = async (text: string) => {
	try {
		await navigator.clipboard.writeText(text);
		return true;
	}
	catch {
		return false;
	}
};

/** Show the text with a copy button, as a click inside the extension is allowed to copy */
const openCopyWindow = async (text: string, note: string, anchorElementId: string) => {
	const url = new URL("/pages/targets.html", window.location.href);
	// What is after the # is not sent to the server
	url.hash = new URLSearchParams({ text, note }).toString();
	await OBR.popover.open({
		id: getPluginId("targets"),
		url: url.href,
		width: 320,
		height: note === "" ? 150 : 200,
		anchorElementId
	});
};

const copyTargets = async (items: Item[], elementId: string) => {
	try {
		const tokens = items.filter((item): item is Image => isImage(item));
		const combatants = await tokenManager.fetchCombatants();
		const names = Object.keys(combatants);
		if (names.length === 0) {
			await OBR.notification.show("There is no active combat in the connected channel.", "WARNING");
			return;
		}

		const targets = new Set<string>();
		const skipped = new Set<string>();
		for (const token of tokens) {
			const name = nameLinks.findCombatantName(token, names);
			// Targeting a group which Avrae shows as one line would hit everyone in it
			if (name === undefined || combatants[name].groupSize !== undefined)
				skipped.add(getTokenName(token) || "Unnamed token");
			else
				targets.add(name);
		}

		const note = skipped.size > 0 ? `Left out, as no single combatant matches: ${[...skipped].join(", ")}.` : "";
		if (targets.size === 0) {
			await OBR.notification.show("None of these tokens match a combatant. You can link them under Name Links.", "WARNING");
			return;
		}

		const text = [...targets].map(toArgument).join(" ");
		if (await copy(text))
			await OBR.notification.show(`Copied ${targets.size} ${targets.size === 1 ? "target" : "targets"}. ${note}`.trim(), note === "" ? "SUCCESS" : "WARNING");
		else
			await openCopyWindow(text, note, elementId);
	}
	catch (error) {
		console.error("Could not copy the targets", error);
		await OBR.notification.show("Could not copy the targets.", "ERROR");
	}
};

/** Add the button to the menu of selected character tokens, for everyone in the room */
export const initCopyTargets = async () => OBR.contextMenu.create({
	id: getPluginId("copyTargets"),
	icons: [{
		icon: "/icons/targets.svg",
		label: "Copy Avrae targets",
		filter: { every: [{ key: "layer", value: "CHARACTER" }, { key: "type", value: "IMAGE" }] }
	}],
	onClick: ({ items }, elementId) => void copyTargets(items, elementId)
});

import type { Image, Item } from "@owlbear-rodeo/sdk";
import OBR, { isImage, isLine } from "@owlbear-rodeo/sdk";

import { getPluginId, isPlayerGM } from "../../helper";
import tokenManager from "../combat/TokenManager";
import { isDrawing, isInside, matchesBounds } from "../map/MapOutlines";
import { MapUnavailableError } from "../map/MapScene";
import { createSightCheck } from "../map/PlayerSight";
import { getCellMiddles } from "../movement/Distances";
import nameLinks from "./NameLinks";
import { getDisplayName, isCharacterToken } from "./Tokens";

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

/** Copy the combatants of these tokens. The remark is shown with the result. */
const copyTargets = async (tokens: Image[], elementId: string, remark = "") => {
	try {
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
			if (name === undefined || combatants[name]?.groupSize !== undefined)
				skipped.add(getDisplayName(token));
			else
				targets.add(name);
		}

		const note = [
			skipped.size > 0 ? `Left out, as no single combatant matches: ${[...skipped].join(", ")}.` : "",
			remark
		].filter(part => part !== "").join(" ");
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

// How far outside of an area the middle of a cell can be, in cells, as the edge often runs exactly through it
const edgeTolerance = 0.05;

/** The tokens inside any of these drawings, or nothing when a drawing can't be read. A token is inside when the middle of one of its cells is. */
const findTokensInside = async (items: Item[]) => {
	const { scene } = OBR;
	const [dpi, type, allTokens] = await Promise.all([scene.grid.getDpi(), scene.grid.getType(), scene.items.getItems(isCharacterToken)]);
	// A line has no inside
	const areas = items.filter(isDrawing).filter(item => !isLine(item));
	const areRead = await Promise.all(areas.map(async item => matchesBounds(item, await scene.items.getItemBounds([item.id]), dpi * 0.1)));
	if (areas.length === 0 || areRead.includes(false))
		return undefined;
	return allTokens.filter(token =>
		getCellMiddles(token, dpi, type).some(middle => areas.some(area => isInside(area, middle, dpi * edgeTolerance))));
};

const copyTargetsInside = async (items: Item[], elementId: string) => {
	try {
		const isGM = await isPlayerGM();
		// Do this first, so that the answer in a scene with other fog says nothing about the tokens
		const canSee = isGM ? () => true : await createSightCheck();
		const tokens = (await findTokensInside(items))?.filter(canSee);
		if (tokens === undefined) {
			await OBR.notification.show("This drawing can't be used as an area. Use a shape like a circle, triangle or rectangle.", "WARNING");
			return;
		}
		if (tokens.length === 0) {
			await OBR.notification.show("There are no tokens in this area.", "INFO");
			return;
		}
		// Only a GM can get these, and everyone in the channel can read the command
		const hidden = tokens.filter(({ visible }) => !visible).map(getDisplayName);
		await copyTargets(tokens, elementId, hidden.length > 0 ? `Hidden from players: ${[...new Set(hidden)].join(", ")}.` : "");
	}
	catch (error) {
		if (error instanceof MapUnavailableError) {
			await OBR.notification.show("Only the GM can copy targets from an area in this scene, because of its fog. You can still select tokens yourself.", "WARNING");
			return;
		}
		console.error("Could not find the targets in the area", error);
		await OBR.notification.show("Could not copy the targets.", "ERROR");
	}
};

/** Add the button to the menu of selected character tokens, for everyone in the room */
const addTokenButton = async () => OBR.contextMenu.create({
	id: getPluginId("copyTargets"),
	icons: [{
		icon: "/icons/targets.svg",
		label: "Copy Avrae targets",
		filter: { every: [{ key: "layer", value: "CHARACTER" }, { key: "type", value: "IMAGE" }] }
	}],
	onClick: ({ items }, elementId) => void copyTargets(items.filter(isImage), elementId)
});

/** Add the button to the menu of selected drawings, for everyone in the room */
const addAreaButton = async () => OBR.contextMenu.create({
	id: getPluginId("copyAreaTargets"),
	icons: [{
		icon: "/icons/targets.svg",
		label: "Copy Avrae targets inside",
		filter: { every: [{ key: "layer", value: "DRAWING" }, { key: "type", value: "LINE", operator: "!=" }] }
	}],
	onClick: ({ items }, elementId) => void copyTargetsInside(items, elementId)
});

export const initCopyTargets = async () => {
	await addTokenButton();
	await addAreaButton();
};

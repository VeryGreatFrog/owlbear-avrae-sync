import type { BoundingBox, Image, Item, Path } from "@owlbear-rodeo/sdk";
import OBR, { buildPath, isImage } from "@owlbear-rodeo/sdk";

import { getPluginId } from "../helper";
import nameLinks from "./NameLinks";
import { roundedRect } from "./TokenCreators";
import tokenManager from "./TokenManager";

const highlightKey = getPluginId("highlight");
const isHighlight = (item: Item) => item.metadata[highlightKey] === true;

// How long the ring is shown, and how many times it blinks in that time
const highlightMs = 2500;
const pulses = 5;
// Every pulse has a bright and a dim half
const pulseMs = highlightMs / (pulses * 2);
// How many grid cells stay visible on each side of the token
const viewMarginCells = 5;

// Counts the highlights, so that a new one stops the one before it
let lastHighlight = 0;

const wait = async (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** A ring around a token, which is a bit larger than the token itself */
const buildRing = (item: Image, { center }: BoundingBox, sceneDpi: number) => {
	// Use the size of the image, as the bounding box grows when a token is rotated
	const width = Math.abs(item.image.width * item.scale.x) / item.grid.dpi * sceneDpi;
	const height = Math.abs(item.image.height * item.scale.y) / item.grid.dpi * sceneDpi;
	const radius = Math.max(width, height) / 2 + sceneDpi * 0.12;

	return buildPath()
		.name("Current Turn Highlight")
		.metadata({ [highlightKey]: true })
		.locked(true)
		.disableHit(true)
		// Below the fog, so it does not give away tokens in the dark
		.layer("ATTACHMENT")
		.position(center)
		.commands(roundedRect(-radius, -radius, radius * 2, radius * 2, radius, radius))
		.fillColor("#ffd54a")
		.fillOpacity(0.2)
		.strokeColor("#ffd54a")
		.strokeOpacity(1)
		.strokeWidth(sceneDpi * 0.08)
		.build();
};

const removeHighlights = async () => {
	const highlights = await OBR.scene.local.getItems(isHighlight);
	await OBR.scene.local.deleteItems(highlights.map(item => item.id));
};

/** Show rings around the tokens for a few seconds. These are local items, so nobody else sees them. */
const highlightTokens = async (tokens: Image[], sceneDpi: number) => {
	const highlight = ++lastHighlight;
	const rings = await Promise.all(tokens.map(async (token) => {
		const boundingBox = await OBR.scene.items.getItemBounds([token.id]);
		return buildRing(token, boundingBox, sceneDpi);
	}));
	await removeHighlights();
	await OBR.scene.local.addItems(rings);

	try {
		const ids = new Set(rings.map(ring => ring.id));
		for (let step = 1; step < pulses * 2; step++) {
			await wait(pulseMs);
			if (highlight !== lastHighlight)
				return;
			const opacity = [1, 0.25][step % 2];
			await OBR.scene.local.updateItems<Path>(item => ids.has(item.id), (drafts) => {
				for (const draft of drafts)
					draft.style.strokeOpacity = opacity;
			});
		}
		await wait(pulseMs);
	}
	finally {
		if (highlight === lastHighlight)
			await removeHighlights();
	}
};

/** Move the view of this player to the tokens, with some of the map around them */
const moveViewTo = async (tokens: Image[], sceneDpi: number) => {
	const { min, max, center, width, height } = await OBR.scene.items.getItemBounds(tokens.map(token => token.id));
	const margin = sceneDpi * viewMarginCells;
	await OBR.viewport.animateToBounds({
		min: { x: min.x - margin, y: min.y - margin },
		max: { x: max.x + margin, y: max.y + margin },
		center,
		width: width + margin * 2,
		height: height + margin * 2
	});
};

/** Highlight whose turn it is and move the view there, only for the GM who asked for it */
export const showCurrentTurn = async () => {
	try {
		// This would show players where hidden tokens and tokens in the fog are
		if (await OBR.player.getRole() !== "GM")
			return;

		if (!await OBR.scene.isReady()) {
			await OBR.notification.show("Open a scene first.", "WARNING");
			return;
		}

		const combatants = await tokenManager.fetchCombatants();
		const names = Object.keys(combatants);
		const currentNames = names.filter(name => combatants[name].isCurrentTurn !== undefined);
		if (currentNames.length === 0) {
			const message = names.length === 0
				? "There is no active combat in this channel."
				: "It is nobody's turn yet.";
			await OBR.notification.show(message, "INFO");
			return;
		}

		const tokens = (await OBR.scene.items.getItems<Image>(item => item.layer === "CHARACTER" && isImage(item)))
			.filter(token => currentNames.includes(nameLinks.findCombatantName(token, names) ?? ""));
		if (tokens.length === 0) {
			// The group is enough when Avrae shows it as one line
			const shownNames = currentNames.filter(name => !combatants[name].isHidden);
			await OBR.notification.show(`It is ${shownNames.join(", ")}'s turn, but no matching token was found.`, "WARNING");
			return;
		}

		const sceneDpi = await OBR.scene.grid.getDpi();
		await Promise.all([
			highlightTokens(tokens, sceneDpi),
			moveViewTo(tokens, sceneDpi)
		]);
	}
	catch (error) {
		console.error("Could not show the current turn", error);
		await OBR.notification.show("Could not show whose turn it is.", "ERROR");
	}
};

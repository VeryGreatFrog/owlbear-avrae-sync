/* Points this player to tokens, by moving the view there and showing rings around them for a few seconds */
import type { BoundingBox, Image, Item, Path } from "@owlbear-rodeo/sdk";
import OBR, { buildPath } from "@owlbear-rodeo/sdk";
import { getPluginId } from "../../helper";
import { roundedRect } from "../markers/MarkerShapes";
import { getTokenSize } from "../tokens/Tokens";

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
	const { width, height } = getTokenSize(item, sceneDpi);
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
export const highlightTokens = async (tokens: Image[], sceneDpi: number) => {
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
			const opacity = step % 2 === 0 ? 1 : 0.25;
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
export const moveViewTo = async (tokens: Image[], sceneDpi: number) => {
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

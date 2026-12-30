import type { BoundingBox, Image, Item } from "@owlbear-rodeo/sdk";
import { buildPath } from "@owlbear-rodeo/sdk";
import { attachMarker, buildMarkerText, centerText, getBarBox } from "./MarkerBuilding";
import { createMarker } from "./Markers";
import { shieldCommands } from "./MarkerShapes";

/** A small shield with the AC, in the top right corner of the grid cells of the token, below the health bar */
export const buildArmorClassToken = (item: Image, boundingBox: BoundingBox, ac: number, sceneDpi: number): Item[] => {
	const bar = getBarBox(item, boundingBox, sceneDpi);
	// Like the health bar, this has the same size on every token
	const width = sceneDpi * 0.2;
	const height = sceneDpi * 0.23;
	const margin = sceneDpi * 0.02;
	const position = { x: bar.position.x + bar.width - width - margin, y: bar.position.y + bar.height + margin };
	const metadata = createMarker("isArmorClass");

	const shield = attachMarker(buildPath(), item, "Armor Class", metadata)
		// Clicks should reach the token below it
		.disableHit(true)
		.layer("ATTACHMENT")
		.disableAttachmentBehavior(["SCALE"])
		.position(position)
		.commands(shieldCommands(width, height))
		.fillColor("black")
		.fillOpacity(0.55)
		.strokeColor("white")
		.strokeOpacity(0.6)
		.strokeWidth(sceneDpi * 0.008)
		.build();

	const text = centerText(`${ac}`, { width, height }, { fontSize: sceneDpi * 0.115 });
	return [shield, buildMarkerText(item, shield.id, position, text, metadata).disableHit(true).build()];
};

import type { BoundingBox, Image } from "@owlbear-rodeo/sdk";
import { buildImage } from "@owlbear-rodeo/sdk";
import { attachMarker, getBarBox } from "./MarkerBuilding";
import { createMarker } from "./Markers";

/** An arrow above the token */
export const buildCurrentTurnToken = (item: Image, boundingBox: BoundingBox, sceneDpi: number) => {
	// Leave room for the health bar
	const bar = getBarBox(item, boundingBox, sceneDpi);
	const scale = (item.grid.dpi / sceneDpi) * 0.15;

	const arrow = buildImage(
		{ height: 256, width: 256, url: `${window.location.origin}/util/currentTurn.svg`, mime: "image/svg" },
		{ dpi: item.grid.dpi, offset: { x: 128, y: 256 } }
	);
	return attachMarker(arrow, item, "Current Turn Marker", createMarker("isCurrentTurn"))
		.position({ x: bar.position.x + bar.width / 2, y: bar.position.y })
		.scale({ x: scale, y: scale })
		.layer("ATTACHMENT")
		.disableHit(true)
		.build();
};

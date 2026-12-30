import type { BoundingBox, Image, Item } from "@owlbear-rodeo/sdk";
import { buildImage, buildPath, buildText } from "@owlbear-rodeo/sdk";
import { capitalizeFirstLetter } from "../../helper";
import { getEffectMarkers } from "./EffectIcons";
import { attachMarker, centerText } from "./MarkerBuilding";
import { createMarker } from "./Markers";
import { roundedRect } from "./MarkerShapes";

const imageSize = 256;

/** An icon for each condition and effect, from the bottom left corner of the token. Without an icon, it gets a badge with letters. */
export const buildConditionTokens = (item: Image, boundingBox: BoundingBox, conditions: string, sceneDpi: number) => {
	// How many icons are next to each other, so that they do not get too large on large tokens
	const columns = item.scale.x >= 2.75 ? 8 : item.scale.x >= 1.75 ? 6 : 4;
	const virtualGrid = imageSize * columns;
	const imageScale = { x: item.scale.x * item.image.width / virtualGrid, y: item.scale.y * item.image.height / virtualGrid };
	// The size of an icon on the map
	const cellWidth = Math.abs(imageScale.x) * imageSize / item.grid.dpi * sceneDpi;
	const cellHeight = Math.abs(imageScale.y) * imageSize / item.grid.dpi * sceneDpi;

	return getEffectMarkers(conditions).flatMap(({ name, icon, letters }, index): Item[] => {
		const spacesUp = Math.floor(index / columns);
		const spacesRight = index % columns;
		const label = capitalizeFirstLetter(name);
		const metadata = createMarker("isCondition");

		if (icon !== undefined) {
			const image = buildImage(
				// The icons are part of the extension, so they are at the same address
				{ height: imageSize, width: imageSize, url: `${window.location.origin}${icon}`, mime: "image/svg" },
				{ dpi: item.grid.dpi, offset: { x: 0 - imageSize * spacesRight, y: imageSize + imageSize * spacesUp } }
			);
			return [
				attachMarker(image, item, label, metadata)
					.position({ x: boundingBox.min.x, y: boundingBox.max.y })
					.scale(imageScale)
					.layer("ATTACHMENT")
					.disableHit(false)
					.build()
			];
		}

		const position = { x: boundingBox.min.x + cellWidth * spacesRight, y: boundingBox.max.y - cellHeight * (spacesUp + 1) };
		const size = Math.min(cellWidth, cellHeight) * 0.88;
		const badge = attachMarker(buildPath(), item, label, metadata)
			.position(position)
			.layer("ATTACHMENT")
			.disableHit(false)
			.commands(roundedRect((cellWidth - size) / 2, (cellHeight - size) / 2, size, size, size / 2, size / 2))
			.fillColor("#646464")
			.fillOpacity(1)
			.strokeColor("white")
			.strokeOpacity(1)
			.strokeWidth(size * 0.08)
			.build();
		const text = attachMarker(buildText(), item, label, metadata)
			.position(position)
			.layer("TEXT")
			.disableHit(true)
			.text(centerText(letters ?? "", { width: cellWidth, height: cellHeight }, { fontSize: size * 0.5, fontWeight: 700 }))
			.build();
		return [badge, text];
	});
};

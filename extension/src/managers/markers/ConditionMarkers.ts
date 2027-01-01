import type { BoundingBox, Image, Item } from "@owlbear-rodeo/sdk";
import { buildImage, buildPath, buildText } from "@owlbear-rodeo/sdk";
import { capitalizeFirstLetter } from "../../helper";
import { getEffectMarkers } from "./EffectIcons";
import { attachMarker, centerText } from "./MarkerBuilding";
import { createMarker } from "./Markers";
import { roundedRect } from "./MarkerShapes";

const imageSize = 256;

/**
 * Where the icons go, in order, on a token which is divided in as many rows as columns. They start at the sides,
 * to keep the picture visible. The bottom row comes last, as the name of the token is there.
 */
const getSlots = (columns: number) => {
	const slots: { row: number; column: number }[] = [];
	for (let index = 0; index < columns; index++) {
		// The first column on the left, the first on the right, the second on the left, and so on
		const column = index % 2 === 0 ? index / 2 : columns - (index + 1) / 2;
		// The armor class is in the top right corner
		for (let row = column === columns - 1 ? 1 : 0; row < columns - 1; row++)
			slots.push({ row, column });
	}
	for (let column = 0; column < columns; column++)
		slots.push({ row: columns - 1, column });
	return slots;
};

/**
 * An icon for each condition and effect, down the left side of the token and then the right side. Without an icon, it gets a badge with letters.
 * How long it lasts is in the corner of it, unless that is outdated.
 */
export const buildConditionTokens = (item: Image, boundingBox: BoundingBox, conditions: string, sceneDpi: number, isOutdated = false) => {
	// How many icons are next to each other, so that they do not get too large on large tokens
	const columns = item.scale.x >= 2.75 ? 8 : item.scale.x >= 1.75 ? 6 : 4;
	const virtualGrid = imageSize * columns;
	const imageScale = { x: item.scale.x * item.image.width / virtualGrid, y: item.scale.y * item.image.height / virtualGrid };
	// The size of an icon on the map
	const cellWidth = Math.abs(imageScale.x) * imageSize / item.grid.dpi * sceneDpi;
	const cellHeight = Math.abs(imageScale.y) * imageSize / item.grid.dpi * sceneDpi;

	const slots = getSlots(columns);
	// There is room for at least 15, and more than that would not fit on the token
	return getEffectMarkers(conditions).slice(0, slots.length).flatMap(({ name, effects, icon, letters, timeLeft }, index): Item[] => {
		const { row, column } = slots[index] ?? { row: 0, column: 0 };
		const label = capitalizeFirstLetter(name);
		const metadata = createMarker("isCondition");
		// A duration which is outdated should not be in the menu either
		const shownEffects = isOutdated ? effects.map(effect => effect.replace(/\s*\[[^\]]*(?:\]|$)/g, "")) : effects;
		const mainMetadata = createMarker("isCondition", { effect: { index, effects: shownEffects, icon, letters } });
		const position = { x: boundingBox.min.x + cellWidth * column, y: boundingBox.min.y + cellHeight * row };
		const size = Math.min(cellWidth, cellHeight) * 0.88;

		/** A dark label in the bottom right corner of what is drawn for the effect, as the icons are white too */
		const buildTime = (below: Item): Item[] => {
			if (timeLeft === undefined || isOutdated)
				return [];
			const height = size * 0.44;
			const width = Math.min(cellWidth, height * (0.5 + 0.5 * timeLeft.length));
			const corner = { x: position.x + cellWidth - width, y: position.y + cellHeight - height };
			const timeLabel = `${label} (time left)`;
			const background = attachMarker(buildPath(), item, timeLabel, metadata)
				.position(corner)
				.layer("ATTACHMENT")
				.disableHit(true)
				.zIndex(below.zIndex + 1)
				.commands(roundedRect(0, 0, width, height, height * 0.3, height * 0.3))
				.fillColor("black")
				.fillOpacity(0.85)
				.strokeOpacity(0)
				.strokeWidth(0)
				.build();
			const text = attachMarker(buildText(), item, timeLabel, metadata)
				.position(corner)
				.layer("TEXT")
				.disableHit(true)
				.text(centerText(timeLeft, { width, height }, { fontSize: height * 0.85, fontWeight: 700 }))
				.build();
			return [background, text];
		};

		if (icon !== undefined) {
			const image = buildImage(
				// The icons are part of the extension, so they are at the same address
				{ height: imageSize, width: imageSize, url: `${window.location.origin}${icon}`, mime: "image/svg" },
				{ dpi: item.grid.dpi, offset: { x: 0 - imageSize * column, y: 0 - imageSize * row } }
			);
			const marker = attachMarker(image, item, label, mainMetadata)
				.position({ x: boundingBox.min.x, y: boundingBox.min.y })
				.scale(imageScale)
				.layer("ATTACHMENT")
				// Clicks should reach the token, as its menu explains the icons
				.disableHit(true)
				.build();
			return [marker, ...buildTime(marker)];
		}

		const badge = attachMarker(buildPath(), item, label, mainMetadata)
			.position(position)
			.layer("ATTACHMENT")
			// Clicks should reach the token, as its menu explains the icons
			.disableHit(true)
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
		return [badge, text, ...buildTime(badge)];
	});
};

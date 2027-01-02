import type { BoundingBox, Image, Item, Metadata, Vector2 } from "@owlbear-rodeo/sdk";
import type { EffectDisplay } from "../room/RoomSettings";
import type { EffectMarker } from "./EffectIcons";
import { buildImage, buildPath, buildText } from "@owlbear-rodeo/sdk";
import { capitalizeFirstLetter, removeDuration } from "../../text";
import { chooseEffects, getEffectMarkers } from "./EffectIcons";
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

/** Where an effect goes on a token */
interface Cell {
	token: Image;
	boundingBox: BoundingBox;
	row: number;
	column: number;
	/** How much an image is scaled to fit in it */
	imageScale: Vector2;
	width: number;
	height: number;
	/** The top left corner on the map */
	position: Vector2;
	/** How large something round in it is */
	size: number;
}

/** The metadata of the item which the menu of the token goes by, and that of what is drawn on top of it */
interface EffectMetadata {
	main: Metadata;
	other: Metadata;
}

const buildIcon = (icon: string, label: string, metadata: Metadata, { token, boundingBox: { min }, row, column, imageScale }: Cell) => {
	const image = buildImage(
		// The icons are part of the extension, so they are at the same address
		{ height: imageSize, width: imageSize, url: `${window.location.origin}${icon}`, mime: "image/svg" },
		{ dpi: token.grid.dpi, offset: { x: 0 - imageSize * column, y: 0 - imageSize * row } }
	);
	return attachMarker(image, token, label, metadata)
		.position({ x: min.x, y: min.y })
		.scale(imageScale)
		.layer("ATTACHMENT")
		// Clicks should reach the token, as its menu explains the icons
		.disableHit(true)
		.build();
};

/** A circle with letters, for an effect without an icon */
const buildBadge = (letters: string, label: string, metadata: EffectMetadata, { token, width, height, position, size }: Cell): [Item, Item] => {
	const badge = attachMarker(buildPath(), token, label, metadata.main)
		.position(position)
		.layer("ATTACHMENT")
		// Clicks should reach the token, as its menu explains the icons
		.disableHit(true)
		.commands(roundedRect((width - size) / 2, (height - size) / 2, size, size, size / 2, size / 2))
		.fillColor("#646464")
		.fillOpacity(1)
		.strokeColor("white")
		.strokeOpacity(1)
		.strokeWidth(size * 0.08)
		.build();
	const text = attachMarker(buildText(), token, label, metadata.other)
		.position(position)
		.layer("TEXT")
		.disableHit(true)
		.text(centerText(letters, { width, height }, { fontSize: size * 0.5, fontWeight: 700 }))
		.build();
	return [badge, text];
};

/** A dark label in the bottom right corner of what is drawn for the effect, as the icons are white too */
const buildTimeLeft = (timeLeft: string, label: string, metadata: Metadata, below: Item, { token, width: cellWidth, height: cellHeight, position, size }: Cell): Item[] => {
	const height = size * 0.44;
	const width = Math.min(cellWidth, height * (0.5 + 0.5 * timeLeft.length));
	const corner = { x: position.x + cellWidth - width, y: position.y + cellHeight - height };
	const name = `${label} (time left)`;
	const background = attachMarker(buildPath(), token, name, metadata)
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
	const text = attachMarker(buildText(), token, name, metadata)
		.position(corner)
		.layer("TEXT")
		.disableHit(true)
		.text(centerText(timeLeft, { width, height }, { fontSize: height * 0.85, fontWeight: 700 }))
		.build();
	return [background, text];
};

/** Nothing to see, but the menu of the token finds the effect by it */
const buildHiddenEffect = (label: string, metadata: Metadata, token: Image, { center }: BoundingBox, size: number) =>
	attachMarker(buildPath(), token, label, metadata)
		.position(center)
		.layer("ATTACHMENT")
		.disableHit(true)
		.commands(roundedRect(-size / 2, -size / 2, size, size, size / 2, size / 2))
		.fillOpacity(0)
		.strokeOpacity(0)
		.strokeWidth(0)
		.build();

interface EffectStyle {
	display: EffectDisplay;
	hidesDurations: boolean;
	/** Whether Avrae left the effects out of its last message, so that their durations are wrong by now */
	isOutdated?: boolean;
}

/**
 * An icon for each condition and effect, down the left side of the token and then the right side. Without an icon, it gets a badge with letters.
 * How long it lasts is in the corner of it, unless that is outdated or turned off. What is not shown is still in the menu of the token.
 */
export const buildConditionTokens = (token: Image, boundingBox: BoundingBox, conditions: string, sceneDpi: number, { display, hidesDurations, isOutdated = false }: EffectStyle) => {
	// How many icons are next to each other, so that they do not get too large on large tokens
	const columns = token.scale.x >= 2.75 ? 8 : token.scale.x >= 1.75 ? 6 : 4;
	const virtualGrid = imageSize * columns;
	const imageScale = { x: token.scale.x * token.image.width / virtualGrid, y: token.scale.y * token.image.height / virtualGrid };
	// The size of a cell on the map
	const width = Math.abs(imageScale.x) * imageSize / token.grid.dpi * sceneDpi;
	const height = Math.abs(imageScale.y) * imageSize / token.grid.dpi * sceneDpi;
	const size = Math.min(width, height) * 0.88;

	const slots = getSlots(columns);
	// There is room for at least 15, and more than that would not fit on the token
	const { shown, hidden } = chooseEffects(getEffectMarkers(conditions), display, slots.length);
	const getMetadata = ({ effects, icon, letters }: EffectMarker, index: number) =>
		// A duration which is outdated should not be in the menu either
		createMarker("isCondition", { effect: { index, effects: isOutdated ? effects.map(removeDuration) : effects, icon, letters } });

	const drawnItems = shown.flatMap((marker, index): Item[] => {
		const { name, icon, letters, timeLeft } = marker;
		const { row, column } = slots[index] ?? { row: 0, column: 0 };
		const position = { x: boundingBox.min.x + width * column, y: boundingBox.min.y + height * row };
		const cell: Cell = { token, boundingBox, row, column, imageScale, width, height, position, size };
		const label = capitalizeFirstLetter(name);
		const metadata: EffectMetadata = {
			main: getMetadata(marker, index),
			other: createMarker("isCondition")
		};

		const drawn: [Item, ...Item[]] = icon === undefined
			? buildBadge(letters ?? "", label, metadata, cell)
			: [buildIcon(icon, label, metadata.main, cell)];
		return timeLeft === undefined || isOutdated || hidesDurations
			? drawn
			: [...drawn, ...buildTimeLeft(timeLeft, label, metadata.other, drawn[0], cell)];
	});
	const hiddenItems = hidden.map((marker, index) =>
		buildHiddenEffect(capitalizeFirstLetter(marker.name), getMetadata(marker, shown.length + index), token, boundingBox, size));
	return [...drawnItems, ...hiddenItems];
};

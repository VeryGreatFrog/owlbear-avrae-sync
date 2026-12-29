import type { BoundingBox, Image, Item, Metadata, PathCommand } from "@owlbear-rodeo/sdk";
import OBR, { buildImage, buildPath, buildText, Command } from "@owlbear-rodeo/sdk";

import { capitalizeFirstLetter, getPluginId } from "../helper";
import { buildDeadMarkerCommands } from "./DeadMarkerShape";
import { getEffectMarkers } from "./EffectIcons";

const urlBase = import.meta.env.DEV ? "http://localhost:5173" : "https://owlbear-avrae-sync.com";

/** The health bar sits above the grid cells of the token, and is always a whole number of cells wide */
const getBarBox = (item: Image, boundingBox: BoundingBox, sceneDpi: number) => {
	// Use the size of the image, as the bounding box grows when a token is rotated
	const toCells = (size: number, scale: number) => Math.max(1, Math.round(Math.abs(size * scale) / item.grid.dpi));
	const width = sceneDpi * toCells(item.image.width, item.scale.x);
	const rows = toCells(item.image.height, item.scale.y);

	// Only the width depends on the token, so the bar looks the same on every size
	const height = sceneDpi * 0.09;
	const centerX = (boundingBox.min.x + boundingBox.max.x) / 2;
	const centerY = (boundingBox.min.y + boundingBox.max.y) / 2;
	// Tokens can be smaller than their cells, but the bar should not be inside them
	const top = Math.min(boundingBox.min.y, centerY - sceneDpi * rows / 2);
	return { width, height, position: { x: centerX - width / 2, y: top - height } };
};

/** The outline of a rectangle, with separate corner radii for its left and right side */
export const roundedRect = (x: number, y: number, width: number, height: number, left: number, right: number): PathCommand[] => {
	const maxX = x + width;
	const maxY = y + height;
	// The weight which makes a conic a quarter circle
	const arc = Math.SQRT1_2;
	return [
		[Command.MOVE, x + left, y],
		[Command.LINE, maxX - right, y],
		[Command.CONIC, maxX, y, maxX, y + right, arc],
		[Command.LINE, maxX, maxY - right],
		[Command.CONIC, maxX, maxY, maxX - right, maxY, arc],
		[Command.LINE, x + left, maxY],
		[Command.CONIC, x, maxY, x, maxY - left, arc],
		[Command.LINE, x, y + left],
		[Command.CONIC, x, y, x + left, y, arc],
		[Command.CLOSE]
	];
};

interface HealthBar {
	/** What the bar shows, used for the name of its items */
	name: string;
	/** The text on the bar */
	label: string;
	color: string;
	/** Which part of the bar is filled, from 0 to 1 */
	fraction: number;
	metadata: Metadata;
}

/** Draw a health bar with vector shapes instead of images, so it stays sharp and is not stretched on larger tokens */
const buildBar = (item: Image, boundingBox: BoundingBox, sceneDpi: number, { name, label, color, fraction, metadata }: HealthBar) => {
	const { width, height, position } = getBarBox(item, boundingBox, sceneDpi);
	const border = height * 0.14;
	const radius = height * 0.25;

	const buildPart = (partName: string, commands: PathCommand[]) => buildPath()
		.name(`${item.text.plainText}: ${partName}`)
		.attachedTo(item.id)
		.metadata(metadata)
		.visible(item.visible)
		.locked(true)
		.disableHit(false)
		.layer("ATTACHMENT")
		.disableAttachmentBehavior(["SCALE"])
		.position(position)
		.commands(commands);

	// Strokes are centered on the outline, so move it inwards to keep the border within the grid cells
	const background = buildPart(`${name} Border`, roundedRect(border / 2, border / 2, width - border, height - border, radius, radius))
		.fillColor("black")
		.fillOpacity(0.45)
		.strokeColor("black")
		.strokeOpacity(1)
		.strokeWidth(border)
		.build();
	const parts: Item[] = [background];

	if (fraction > 0) {
		const innerRadius = radius - border / 2;
		const innerWidth = width - border * 2;
		const fillWidth = Math.max(innerRadius * 2, innerWidth * Math.min(1, fraction));
		// The end of the bar is straight, unless it reaches the rounded border
		const endRadius = fillWidth > innerWidth - innerRadius ? innerRadius : 0;
		parts.push(buildPart(name, roundedRect(border, border, fillWidth, height - border * 2, innerRadius, endRadius))
			.fillColor(color)
			.fillOpacity(1)
			.strokeOpacity(0)
			.strokeWidth(0)
			.zIndex(background.zIndex + 1)
			.build());
	}

	const text = buildText()
		.attachedTo(background.id)
		.layer("TEXT")
		.locked(true)
		.visible(item.visible)
		.metadata(metadata)
		.disableAttachmentBehavior(["SCALE"])
		.text({
			plainText: label,
			type: "PLAIN",
			style: {
				fillColor: "white",
				fillOpacity: 1,
				strokeColor: "black",
				strokeOpacity: 1,
				strokeWidth: sceneDpi * 0.008,
				textAlign: "CENTER",
				textAlignVertical: "MIDDLE",
				fontFamily: "roboto",
				fontSize: height * 0.85,
				fontWeight: 400,
				lineHeight: 1,
				padding: 0
			},
			richText: [],
			width,
			height
		})
		.position(position)
		.build();
	return [...parts, text];
};

export const buildHealthToken = (item: Image, boundingBox: BoundingBox, [hp, maxHp, tempHp]: [number, number, number], sceneDpi: number, isOutdated = false) =>
	buildBar(item, boundingBox, sceneDpi, {
		name: "Healthbar",
		label: `${hp}/${maxHp}${tempHp ? ` + ${tempHp}` : ""}${isOutdated ? " ?" : ""}`,
		color: "#db2525",
		// Always show a bit of health, also when a combatant is down
		fraction: maxHp > 0 ? Math.max(0.02, hp / maxHp) : 0,
		metadata: { [getPluginId("metadata")]: { isHealth: true } }
	});

// Avrae does not share the exact health of these combatants, so each status has a fixed length
const healthStatuses: Record<string, { color: string; fraction: number }> = {
	Healthy: { color: "#27a211", fraction: 1 },
	Injured: { color: "#e0ce1d", fraction: 0.75 },
	Bloodied: { color: "#d56b14", fraction: 0.4 },
	Critical: { color: "#cf242f", fraction: 0.1 },
	Dead: { color: "#211919", fraction: 1 },
	// Avrae uses this for combatants without a maximum health
	"Very Dead": { color: "#211919", fraction: 1 }
};

export const isDead = (hpStatus?: string) => hpStatus === "Dead" || hpStatus === "Very Dead";

/** A red X over the whole token. It remembers whose death it shows, as it stays when that combatant leaves the combat. */
export const buildDeadMarker = (item: Image, boundingBox: BoundingBox, combatantName: string, sceneDpi: number) => {
	const width = Math.abs(item.image.width * item.scale.x) / item.grid.dpi * sceneDpi;
	const height = Math.abs(item.image.height * item.scale.y) / item.grid.dpi * sceneDpi;
	const size = Math.min(width, height) * 0.85;

	return buildPath()
		.name(`${item.text.plainText}: Dead Marker`)
		.attachedTo(item.id)
		.metadata({ [getPluginId("metadata")]: { isHealthStatus: true, deadCombatant: combatantName } })
		.visible(item.visible)
		.locked(true)
		// Clicks should reach the token below it
		.disableHit(true)
		.layer("ATTACHMENT")
		.position({ x: (boundingBox.min.x + boundingBox.max.x) / 2, y: (boundingBox.min.y + boundingBox.max.y) / 2 })
		.commands(buildDeadMarkerCommands(size))
		.fillColor("#cd5858")
		.fillOpacity(1)
		.strokeColor("black")
		.strokeOpacity(1)
		.strokeWidth(size * 0.015)
		.build();
};

/** Avrae only shows a status instead of numbers for private combatants, which are the creatures of the DM */
export const buildHealthStatusToken = (item: Image, boundingBox: BoundingBox, combatantName: string, hpStatus: string, sceneDpi: number, isOutdated = false): Item[] => {
	const metadata = { [getPluginId("metadata")]: { isHealthStatus: true } };
	const bar = buildBar(item, boundingBox, sceneDpi, {
		name: `${hpStatus} Bar`,
		label: `${hpStatus}${isOutdated ? " ?" : ""}`,
		...(healthStatuses[hpStatus] ?? { color: "black", fraction: 0 }),
		metadata
	});
	return isDead(hpStatus) ? [buildDeadMarker(item, boundingBox, combatantName, sceneDpi), ...bar] : bar;
};

/** The outline of a shield, with its top left corner at 0,0 */
const shieldCommands = (width: number, height: number): PathCommand[] => [
	[Command.MOVE, 0, height * 0.12],
	[Command.QUAD, width * 0.3, height * 0.12, width / 2, 0],
	[Command.QUAD, width * 0.7, height * 0.12, width, height * 0.12],
	[Command.LINE, width, height * 0.5],
	[Command.QUAD, width, height * 0.82, width / 2, height],
	[Command.QUAD, 0, height * 0.82, 0, height * 0.5],
	[Command.CLOSE]
];

/** A small shield with the AC, in the top right corner of the grid cells of the token, below the health bar */
export const buildArmorClassToken = (item: Image, boundingBox: BoundingBox, ac: number, sceneDpi: number): Item[] => {
	const bar = getBarBox(item, boundingBox, sceneDpi);
	// Like the health bar, this has the same size on every token
	const width = sceneDpi * 0.2;
	const height = sceneDpi * 0.23;
	const margin = sceneDpi * 0.02;
	const position = { x: bar.position.x + bar.width - width - margin, y: bar.position.y + bar.height + margin };
	const metadata = { [getPluginId("metadata")]: { isArmorClass: true } };

	const shield = buildPath()
		.name(`${item.text.plainText}: Armor Class`)
		.attachedTo(item.id)
		.metadata(metadata)
		.visible(item.visible)
		.locked(true)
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

	const text = buildText()
		.attachedTo(shield.id)
		.layer("TEXT")
		.locked(true)
		.disableHit(true)
		.visible(item.visible)
		.metadata(metadata)
		.disableAttachmentBehavior(["SCALE"])
		.text({
			plainText: `${ac}`,
			type: "PLAIN",
			style: {
				fillColor: "white",
				fillOpacity: 1,
				strokeColor: "black",
				strokeOpacity: 1,
				strokeWidth: 0,
				textAlign: "CENTER",
				textAlignVertical: "MIDDLE",
				fontFamily: "roboto",
				fontSize: sceneDpi * 0.115,
				fontWeight: 400,
				lineHeight: 1,
				padding: 0
			},
			richText: [],
			width,
			height
		})
		.position(position)
		.build();
	return [shield, text];
};

const imageSize = 256;

/** An icon for each condition and effect, from the bottom left corner of the token. Without an icon, it gets a badge with letters. */
export const buildConditionTokens = async (item: Image, boundingBox: BoundingBox, conditions: string, sceneDpi: number) => {
	const scale = item.scale.x;
	let width = 4;

	if (scale >= 1.75) {
		width = 6;
	}
	if (scale >= 2.75) {
		width = 8;
	}

	const virtualGrid = imageSize * width;
	const imageScale = { x: item.scale.x * item.image.width / virtualGrid, y: item.scale.y * item.image.height / virtualGrid };
	// The size of an icon on the map
	const cellWidth = Math.abs(imageScale.x) * imageSize / item.grid.dpi * sceneDpi;
	const cellHeight = Math.abs(imageScale.y) * imageSize / item.grid.dpi * sceneDpi;

	return getEffectMarkers(conditions).flatMap(({ name, icon, letters }, index): Item[] => {
		const spacesUp = Math.floor(index / width);
		const spacesRight = index % width;
		const itemName = `${item.text.plainText}: ${capitalizeFirstLetter(name)}`;
		const metadata = { [getPluginId("metadata")]: { isCondition: true } };

		if (icon !== undefined) {
			return [
				buildImage(
					// The icons are part of the extension, so they are at the same address
					{ height: imageSize, width: imageSize, url: `${window.location.origin}${icon}`, mime: "image/svg" },
					{ dpi: item.grid.dpi, offset: { x: 0 - imageSize * spacesRight, y: imageSize + imageSize * spacesUp } }
				)
					.name(itemName)
					.attachedTo(item.id)
					.position({ x: boundingBox.min.x, y: boundingBox.max.y })
					.metadata(metadata)
					.locked(true)
					.visible(item.visible)
					.scale(imageScale)
					.layer("ATTACHMENT")
					.disableHit(false)
					.build()
			];
		}

		const position = { x: boundingBox.min.x + cellWidth * spacesRight, y: boundingBox.max.y - cellHeight * (spacesUp + 1) };
		const size = Math.min(cellWidth, cellHeight) * 0.88;
		const badge = buildPath()
			.name(itemName)
			.attachedTo(item.id)
			.position(position)
			.metadata(metadata)
			.locked(true)
			.visible(item.visible)
			.layer("ATTACHMENT")
			.disableHit(false)
			.commands(roundedRect((cellWidth - size) / 2, (cellHeight - size) / 2, size, size, size / 2, size / 2))
			.fillColor("#646464")
			.fillOpacity(1)
			.strokeColor("white")
			.strokeOpacity(1)
			.strokeWidth(size * 0.08)
			.build();
		const text = buildText()
			.name(itemName)
			.attachedTo(item.id)
			.position(position)
			.metadata(metadata)
			.locked(true)
			.visible(item.visible)
			.layer("TEXT")
			.disableHit(true)
			.text({
				plainText: letters ?? "",
				type: "PLAIN",
				style: {
					fillColor: "white",
					fillOpacity: 1,
					strokeColor: "black",
					strokeOpacity: 1,
					strokeWidth: 0,
					textAlign: "CENTER",
					textAlignVertical: "MIDDLE",
					fontFamily: "roboto",
					fontSize: size * 0.5,
					fontWeight: 700,
					lineHeight: 1,
					padding: 0
				},
				richText: [],
				width: cellWidth,
				height: cellHeight
			})
			.build();
		return [badge, text];
	});
};

export const buildCurrentTurnToken = async (item: Image, boundingBox: BoundingBox) => {
	const sceneDpi = await OBR.scene.grid.getDpi();
	// Leave room for the health bar
	const bar = getBarBox(item, boundingBox, sceneDpi);
	const scale = (item.grid.dpi / sceneDpi) * 0.15;

	const currentTurn = buildImage(
		{ height: 256, width: 256, url: `${urlBase}/util/currentTurn.svg`, mime: "image/svg" },
		{ dpi: item.grid.dpi, offset: { x: 128, y: 256 } }
	)
		.name(`${item.text.plainText}: Current Turn Marker`)
		.attachedTo(item.id)
		.position({ x: bar.position.x + bar.width / 2, y: bar.position.y })
		.metadata({ [getPluginId("metadata")]: { isCurrentTurn: true } })
		.locked(true)
		.visible(item.visible)
		.scale({ x: scale, y: scale })
		.layer("ATTACHMENT")
		.disableHit(true)
		.build();

	return [currentTurn];
};

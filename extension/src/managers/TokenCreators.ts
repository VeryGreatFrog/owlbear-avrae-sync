import type { BoundingBox, Image, Item, Metadata, PathCommand } from "@owlbear-rodeo/sdk";
import OBR, { buildImage, buildPath, buildText, Command } from "@owlbear-rodeo/sdk";

import { capitalizeFirstLetter, getPluginId } from "../helper";
import { buildDeadMarkerCommands } from "./DeadMarkerShape";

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

/** A red X over the whole token */
const buildDeadMarker = (item: Image, boundingBox: BoundingBox, sceneDpi: number, metadata: Metadata) => {
	const width = Math.abs(item.image.width * item.scale.x) / item.grid.dpi * sceneDpi;
	const height = Math.abs(item.image.height * item.scale.y) / item.grid.dpi * sceneDpi;
	const size = Math.min(width, height) * 0.85;

	return buildPath()
		.name(`${item.text.plainText}: Dead Marker`)
		.attachedTo(item.id)
		.metadata(metadata)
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
export const buildHealthStatusToken = (item: Image, boundingBox: BoundingBox, hpStatus: string, sceneDpi: number, isOutdated = false): Item[] => {
	const metadata = { [getPluginId("metadata")]: { isHealthStatus: true } };
	const bar = buildBar(item, boundingBox, sceneDpi, {
		name: `${hpStatus} Bar`,
		label: `${hpStatus}${isOutdated ? " ?" : ""}`,
		...(healthStatuses[hpStatus] ?? { color: "black", fraction: 0 }),
		metadata
	});
	const isDead = hpStatus === "Dead" || hpStatus === "Very Dead";
	return isDead ? [buildDeadMarker(item, boundingBox, sceneDpi, metadata), ...bar] : bar;
};

const conditionTokens = ["blessed", "blinded", "charmed", "deafened", "frightened", "grappled", "incapacitated", "invisible", "paralyzed", "petrified", "poisoned", "prone", "restrained", "stunned", "unconscious", "hasted", "dodge", "slowed"];
const imageSize = 256;

export const buildConditionTokens = async (item: Image, boundingBox: BoundingBox, conditions: string) => {
	const images: Image[] = [];
	const scale = item.scale.x;
	let width = 4;

	if (scale >= 1.75) {
		width = 6;
	}
	if (scale >= 2.75) {
		width = 8;
	}

	const virtualGrid = imageSize * width;

	for (const token of conditionTokens) {
		if (conditions.includes(token)) {
			const spacesUp = Math.floor(images.length / width);
			const spacesRight = images.length % width;

			images.push(buildImage(
				{ height: imageSize, width: imageSize, url: `${urlBase}/conditions/${token}.svg`, mime: "image/svg" },
				{ dpi: item.grid.dpi, offset: { x: 0 - imageSize * spacesRight, y: imageSize + imageSize * spacesUp } }
			)
				.name(`${item.text.plainText}: ${capitalizeFirstLetter(token)}`)
				.attachedTo(item.id)
				.position({ x: boundingBox.min.x, y: boundingBox.max.y })
				.metadata({ [getPluginId("metadata")]: { isCondition: true } })
				.locked(true)
				.visible(item.visible)
				.scale({ x: item.scale.x * item.image.width / virtualGrid, y: item.scale.y * item.image.height / virtualGrid })
				.layer("ATTACHMENT")
				.disableHit(false)
				.build()
			);
		}
	}
	return images;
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

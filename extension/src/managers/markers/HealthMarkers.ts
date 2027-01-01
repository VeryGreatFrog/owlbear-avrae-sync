/* Draws the health of a combatant on its token: a bar, a skull on dead creatures and a heart on player characters at 0 HP */
import type { BoundingBox, Image, Item, Metadata, PathCommand } from "@owlbear-rodeo/sdk";
import type { CombatantData } from "../../types";
import type { HealthDisplay } from "../room/RoomSettings";
import { buildPath } from "@owlbear-rodeo/sdk";
import { getTokenSize } from "../tokens/Tokens";
import { attachMarker, buildMarkerText, centerText, getBarBox, getCenter } from "./MarkerBuilding";
import { createMarker } from "./Markers";
import { heartbeatCommands, heartCommands, roundedRect, skullCommands, teethCommands } from "./MarkerShapes";

interface HealthBar {
	/** What the bar shows, used for the name of its items */
	name: string;
	/** The text on the bar, which can be empty */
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

	const buildPart = (partName: string, commands: PathCommand[]) => attachMarker(buildPath(), item, partName, metadata)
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

	if (label === "")
		return parts;
	const text = centerText(label, { width, height }, { fontSize: height * 0.85, strokeWidth: sceneDpi * 0.008 });
	return [...parts, buildMarkerText(item, background.id, position, text, metadata).build()];
};

/** What it says on the bar. Someone who may not know the health can still see that it is outdated. */
const getLabel = (health: string, display: HealthDisplay, isOutdated: boolean) =>
	[...display === "words" ? [health] : [], ...isOutdated ? ["?"] : []].join(" ");

/** How to draw the health of a combatant */
interface HealthStyle {
	display: HealthDisplay;
	/** Whether Avrae does not show the health now, so that this is the last known one */
	isOutdated?: boolean;
}

export const buildHealthToken = (item: Image, boundingBox: BoundingBox, [hp, maxHp, tempHp]: [number, number, number], sceneDpi: number, { display, isOutdated = false }: HealthStyle) =>
	display === "none"
		? []
		: buildBar(item, boundingBox, sceneDpi, {
				name: "Healthbar",
				label: getLabel(`${hp}/${maxHp}${tempHp ? ` + ${tempHp}` : ""}`, display, isOutdated),
				color: "#db2525",
				// Always show a bit of health, also when a combatant is down
				fraction: maxHp > 0 ? Math.max(0.02, hp / maxHp) : 0,
				metadata: createMarker("isHealth")
			});

// Avrae does not share the exact health of these combatants, so each status has a fixed length
const healthStatuses: Record<string, { color: string; fraction: number }> = {
	"Healthy": { color: "#27a211", fraction: 1 },
	"Injured": { color: "#e0ce1d", fraction: 0.75 },
	"Bloodied": { color: "#d56b14", fraction: 0.4 },
	"Critical": { color: "#cf242f", fraction: 0.1 },
	"Dead": { color: "#211919", fraction: 1 },
	// Avrae uses this for combatants without a maximum health
	"Very Dead": { color: "#211919", fraction: 1 }
};

export const isDead = (hpStatus?: string) => hpStatus === "Dead" || hpStatus === "Very Dead";

interface HealthSymbol {
	name: string;
	metadata: Metadata;
	/** How dark the token gets, from 0 to 1 */
	shadeOpacity: number;
	/** The size of the symbol, as a part of the token */
	scale: number;
	/** The outline of the white symbol for a size */
	shape: (size: number) => PathCommand[];
	/** The dark lines on it for a size */
	lines: (size: number) => PathCommand[];
}

/** A dark token with a white symbol on it */
const buildSymbol = (item: Image, boundingBox: BoundingBox, sceneDpi: number, { name, metadata, shadeOpacity, scale, shape, lines }: HealthSymbol): Item[] => {
	const { width, height } = getTokenSize(item, sceneDpi);
	const size = Math.min(width, height);

	const buildPart = (commands: PathCommand[]) => attachMarker(buildPath(), item, name, metadata)
		// Clicks should reach the token below it
		.disableHit(true)
		.layer("ATTACHMENT")
		.position(getCenter(boundingBox))
		.commands(commands);

	const shade = buildPart(roundedRect(-size / 2, -size / 2, size, size, size / 2, size / 2))
		.fillColor("#10131f")
		.fillOpacity(shadeOpacity)
		.strokeOpacity(0)
		.strokeWidth(0)
		.build();
	const symbol = buildPart(shape(size * scale))
		.fillRule("evenodd")
		.fillColor("white")
		.fillOpacity(0.95)
		.strokeColor("black")
		.strokeOpacity(1)
		.strokeWidth(size * 0.015)
		.zIndex(shade.zIndex + 1)
		.build();
	const details = buildPart(lines(size * scale))
		.fillOpacity(0)
		.strokeColor("#10131f")
		.strokeOpacity(1)
		.strokeWidth(size * 0.03)
		.zIndex(shade.zIndex + 2)
		.build();
	return [shade, symbol, details];
};

/** A skull for a dead creature. It remembers whose death it shows, as it stays when that combatant leaves the combat. */
export const buildDeadMarker = (item: Image, boundingBox: BoundingBox, combatantName: string, sceneDpi: number) =>
	buildSymbol(item, boundingBox, sceneDpi, {
		name: "Dead Marker",
		metadata: createMarker("isHealthStatus", { deadCombatant: combatantName }),
		// Darker than someone who is down, so that they also differ from far away
		shadeOpacity: 0.65,
		scale: 0.5,
		shape: skullCommands,
		lines: teethCommands
	});

/** Whether a player character is at 0 HP. Creatures die at that point, and Avrae does not say when a player character does. */
export const isDowned = ({ isPlayer, hp, maxHp }: CombatantData) => isPlayer === true && Boolean(maxHp) && (hp ?? 0) <= 0;

/** A heart for someone who is down but not dead */
export const buildDownedMarker = (item: Image, boundingBox: BoundingBox, sceneDpi: number) =>
	buildSymbol(item, boundingBox, sceneDpi, {
		name: "Downed Marker",
		metadata: createMarker("isDowned"),
		shadeOpacity: 0.55,
		scale: 0.46,
		shape: heartCommands,
		lines: heartbeatCommands
	});

/** Avrae only shows a status instead of numbers for private combatants, which are the creatures of the DM. A dead one always gets a skull. */
export const buildHealthStatusToken = (item: Image, boundingBox: BoundingBox, combatantName: string, hpStatus: string, sceneDpi: number, { display, isOutdated = false }: HealthStyle): Item[] => {
	const bar = display === "none"
		? []
		: buildBar(item, boundingBox, sceneDpi, {
				name: "Healthbar",
				label: getLabel(hpStatus, display, isOutdated),
				...(healthStatuses[hpStatus] ?? { color: "black", fraction: 0 }),
				metadata: createMarker("isHealthStatus")
			});
	return isDead(hpStatus) ? [...buildDeadMarker(item, boundingBox, combatantName, sceneDpi), ...bar] : bar;
};

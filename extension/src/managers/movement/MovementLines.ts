/* Draws the movement of this turn. These are local items, which nobody else gets, on layers below the fog. */
import type { Item, Vector2 } from "@owlbear-rodeo/sdk";
import type { MeasuredPath } from "./Distances";
import OBR, { buildLabel, buildLine, buildShape } from "@owlbear-rodeo/sdk";
import { getPluginId } from "../../helper";

const lineKey = getPluginId("movement");
const isLineItem = (item: Item) => item.metadata[lineKey] === true;

const buildSegment = (from: Vector2, to: Vector2, sceneDpi: number) => buildLine()
	.name("Movement")
	.metadata({ [lineKey]: true })
	.locked(true)
	.disableHit(true)
	.layer("DRAWING")
	.startPosition(from)
	.endPosition(to)
	.strokeColor("white")
	.strokeOpacity(0.55)
	.strokeWidth(sceneDpi * 0.05)
	.strokeDash([sceneDpi * 0.16, sceneDpi * 0.1])
	.build();

/** A dot where a segment starts */
const buildStop = (position: Vector2, sceneDpi: number) => buildShape()
	.name("Movement Stop")
	.metadata({ [lineKey]: true })
	.locked(true)
	.disableHit(true)
	.layer("DRAWING")
	.shapeType("CIRCLE")
	.position(position)
	.width(sceneDpi * 0.16)
	.height(sceneDpi * 0.16)
	.fillColor("white")
	.fillOpacity(0.8)
	.strokeOpacity(0)
	.strokeWidth(0)
	.build();

const buildDistance = (from: Vector2, to: Vector2, text: string, sceneDpi: number) => buildLabel()
	.name("Movement Distance")
	.metadata({ [lineKey]: true })
	.locked(true)
	.disableHit(true)
	.layer("TEXT")
	.position({ x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 })
	.plainText(text)
	.fontSize(sceneDpi * 0.11)
	.fontWeight(600)
	.padding(sceneDpi * 0.03)
	.lineHeight(1)
	.backgroundColor("#14141a")
	.backgroundOpacity(0.75)
	.cornerRadius(sceneDpi * 0.04)
	.pointerWidth(0)
	.pointerHeight(0)
	.build();

/** Every segment has its own distance, and the last one also has the total */
const buildPathItems = ({ points, distances, total }: MeasuredPath, sceneDpi: number): Item[] =>
	points.slice(1).flatMap((to, index): Item[] => {
		const from = points[index]!;
		const distance = distances[index];
		const isLast = index === points.length - 2;
		const parts: Item[] = [buildSegment(from, to, sceneDpi), buildStop(from, sceneDpi)];
		if (distance !== undefined)
			parts.push(buildDistance(from, to, isLast && index > 0 ? `${distance} (${total} total)` : distance, sceneDpi));
		return parts;
	});

/** Replace what is drawn now */
export const drawPaths = async (paths: MeasuredPath[]) => {
	const sceneDpi = await OBR.scene.grid.getDpi();
	const items = paths.flatMap(path => buildPathItems(path, sceneDpi));
	const old = await OBR.scene.local.getItems(isLineItem);
	if (items.length > 0)
		await OBR.scene.local.addItems(items);
	if (old.length > 0)
		await OBR.scene.local.deleteItems(old.map(({ id }) => id));
};

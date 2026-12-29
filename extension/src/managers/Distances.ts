import type { GridScale, GridType, Image, Vector2 } from "@owlbear-rodeo/sdk";
import OBR from "@owlbear-rodeo/sdk";

/** The middles of the first and last grid cell which a token stands on, from left to right and from top to bottom */
const getCells = ({ position, rotation, scale, image, grid }: Image, dpi: number) => {
	const toCells = (size: number) => Math.max(1, Math.round(Math.abs(size) / grid.dpi));
	const size = [toCells(image.width * scale.x), toCells(image.height * scale.y)];
	// On its side, the width of a token is its height on the map
	const isSideways = Math.round(rotation / 90) % 2 !== 0;
	const [columns, rows] = isSideways ? size.reverse() : size;

	// The position of a token is not always its middle
	const angle = rotation * Math.PI / 180;
	const x = (image.width / 2 - grid.offset.x) / grid.dpi * dpi * scale.x;
	const y = (image.height / 2 - grid.offset.y) / grid.dpi * dpi * scale.y;
	const middle = {
		x: position.x + x * Math.cos(angle) - y * Math.sin(angle),
		y: position.y + x * Math.sin(angle) + y * Math.cos(angle)
	};
	const [halfWidth, halfHeight] = [(columns - 1) / 2 * dpi, (rows - 1) / 2 * dpi];
	return { middle, x: [middle.x - halfWidth, middle.x + halfWidth], y: [middle.y - halfHeight, middle.y + halfHeight] };
};

/** The places in two ranges which are closest to each other */
const getNearest = ([minA, maxA]: number[], [minB, maxB]: number[]) => {
	if (maxA < minB)
		return [maxA, minB];
	if (maxB < minA)
		return [minA, maxB];
	const shared = Math.max(minA, minB);
	return [shared, shared];
};

/** Between which points to measure. On a square grid, large tokens are measured from their nearest squares, like in D&D. */
const getPoints = (from: Image, to: Image, dpi: number, type: GridType): [Vector2, Vector2] => {
	const [a, b] = [getCells(from, dpi), getCells(to, dpi)];
	if (type !== "SQUARE")
		return [a.middle, b.middle];
	const [fromX, toX] = getNearest(a.x, b.x);
	const [fromY, toY] = getNearest(a.y, b.y);
	return [{ x: fromX, y: fromY }, { x: toX, y: toY }];
};

export const formatDistance = (cells: number, { parsed: { multiplier, unit, digits } }: GridScale) =>
	`${Number((cells * multiplier).toFixed(digits))} ${unit.trim()}`.trim();

/** How far tokens are from another one, by item ID, with the measurement and scale of the scene. Without elevation, as Owlbear does not have that. */
export const measureDistances = async (from: Image, others: Image[]): Promise<Map<string, string>> => {
	try {
		const { grid } = OBR.scene;
		const [dpi, type, scale] = await Promise.all([grid.getDpi(), grid.getType(), grid.getScale()]);
		// On these grids a cell is not as wide or high as the grid size, so there is nothing to compare with
		if (type === "ISOMETRIC" || type === "DIMETRIC")
			return new Map();

		// Owlbear does not say if its distances are in cells or in the unit of the scale, so compare them with one cell
		const start = await grid.snapPosition({ x: 0, y: 0 }, 1, false, true);
		const next = type === "HEX_HORIZONTAL" ? { x: start.x, y: start.y + dpi } : { x: start.x + dpi, y: start.y };
		const oneCell = await grid.getDistance(start, next);
		if (!(oneCell > 0))
			return new Map();

		return new Map(await Promise.all(others.map(async (other) => {
			const distance = await grid.getDistance(...getPoints(from, other, dpi, type));
			return [other.id, formatDistance(distance / oneCell, scale)] as const;
		})));
	}
	catch (error) {
		// The map is still useful without distances
		console.error("Could not measure the distances", error);
		return new Map();
	}
};

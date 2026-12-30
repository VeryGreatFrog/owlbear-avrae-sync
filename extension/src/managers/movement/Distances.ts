import type { GridScale, GridType, Image, Vector2 } from "@owlbear-rodeo/sdk";
import OBR from "@owlbear-rodeo/sdk";
import { countCells } from "../tokens/Tokens";

/** The first and last place in one direction */
type Range = [min: number, max: number];

/** The middles of the first and last grid cell which a token stands on, from left to right and from top to bottom */
const getCells = ({ position, rotation, scale, image, grid }: Image, dpi: number): { middle: Vector2; x: Range; y: Range } => {
	const [width, height] = [countCells(image.width * scale.x, grid.dpi), countCells(image.height * scale.y, grid.dpi)];
	// On its side, the width of a token is its height on the map
	const isSideways = Math.round(rotation / 90) % 2 !== 0;
	const [columns, rows] = isSideways ? [height, width] : [width, height];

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

/** The middle of every grid cell which a token stands on. On other grids than a square one, just the middle of the token. */
export const getCellMiddles = (token: Image, dpi: number, type: GridType): Vector2[] => {
	const { middle, x: [minX, maxX], y: [minY, maxY] } = getCells(token, dpi);
	if (type !== "SQUARE")
		return [middle];
	const toSteps = (min: number, max: number) => Array.from({ length: Math.round((max - min) / dpi) + 1 }, (_, index) => min + index * dpi);
	return toSteps(minX, maxX).flatMap(x => toSteps(minY, maxY).map(y => ({ x, y })));
};

/** The places in two ranges which are closest to each other */
const getNearest = ([minA, maxA]: Range, [minB, maxB]: Range): [inA: number, inB: number] => {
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

/** Get what is needed to measure in this scene, or nothing on a grid where that is not possible */
const readMeasurement = async () => {
	const { grid } = OBR.scene;
	const [dpi, type, scale] = await Promise.all([grid.getDpi(), grid.getType(), grid.getScale()]);
	// On these grids a cell is not as wide or high as the grid size, so there is nothing to compare with
	if (type === "ISOMETRIC" || type === "DIMETRIC")
		return undefined;

	// Owlbear does not say if its distances are in cells or in the unit of the scale, so compare them with one cell
	const start = await grid.snapPosition({ x: 0, y: 0 }, 1, false, true);
	const next = type === "HEX_HORIZONTAL" ? { x: start.x, y: start.y + dpi } : { x: start.x + dpi, y: start.y };
	const oneCell = await grid.getDistance(start, next);
	if (!(oneCell > 0))
		return undefined;
	/** The distance in cells */
	const measure = async (from: Vector2, to: Vector2) => await grid.getDistance(from, to) / oneCell;
	const format = (cells: number) => formatDistance(cells, scale);
	return { dpi, type, measure, format };
};

/** How far tokens are from another one, by item ID, with the measurement and scale of the scene. Without elevation, as Owlbear does not have that. */
export const measureDistances = async (from: Image, others: Image[]): Promise<Map<string, string>> => {
	try {
		const measurement = await readMeasurement();
		if (!measurement)
			return new Map();
		const { dpi, type, measure, format } = measurement;
		return new Map(await Promise.all(others.map(async other =>
			[other.id, format(await measure(...getPoints(from, other, dpi, type)))] as const)));
	}
	catch (error) {
		// The map is still useful without distances
		console.error("Could not measure the distances", error);
		return new Map();
	}
};

export interface MeasuredPath {
	/** The middle of the token at every stop */
	points: Vector2[];
	/** The length of every segment, or nothing when that can't be measured */
	distances: (string | undefined)[];
	total?: string;
}

/** Measure the straight lines between the places where a token was, from middle to middle */
export const measurePath = async (token: Image, path: Vector2[]): Promise<MeasuredPath> => {
	const dpi = await OBR.scene.grid.getDpi();
	const points = path.map(position => getCells({ ...token, position }, dpi).middle);
	const segments = points.slice(1).map((to, index) => [points[index]!, to] as const);
	try {
		const measurement = await readMeasurement();
		if (measurement) {
			const { measure, format } = measurement;
			const cells = await Promise.all(segments.map(async ([from, to]) => measure(from, to)));
			return { points, distances: cells.map(format), total: format(cells.reduce((sum, value) => sum + value, 0)) };
		}
	}
	catch (error) {
		// The lines are still useful without distances
		console.error("Could not measure the movement", error);
	}
	return { points, distances: segments.map(() => undefined) };
};

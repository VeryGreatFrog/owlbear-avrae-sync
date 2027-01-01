import type { BoundingBox, Curve, Image, Item, Line, Path, PathCommand, Shape, Vector2 } from "@owlbear-rodeo/sdk";
import { Command, isCurve, isLine, isPath, isShape } from "@owlbear-rodeo/sdk";

export type Drawing = Shape | Path | Curve | Line;

export interface Outline {
	/** Lists of points, relative to the item */
	contours: Vector2[][];
	isClosed: boolean;
	fillRule: CanvasFillRule;
}

// How many straight pieces each curve is drawn with
const curveSteps = 24;

export const isDrawing = (item: Item): item is Drawing => isShape(item) || isPath(item) || isCurve(item) || isLine(item);

/** Turn a point of an item into a point on the map */
export const toMap = ({ position, rotation, scale }: Item) => {
	const angle = rotation * Math.PI / 180;
	const [sin, cos] = [Math.sin(angle), Math.cos(angle)];
	return ({ x, y }: Vector2): Vector2 => ({
		x: position.x + x * scale.x * cos - y * scale.y * sin,
		y: position.y + x * scale.x * sin + y * scale.y * cos
	});
};

/** Where the corners of an image are on the map */
export const getImageCorners = (item: Image, dpi: number): [topLeft: Vector2, topRight: Vector2, bottomRight: Vector2, bottomLeft: Vector2] => {
	const scale = dpi / item.grid.dpi;
	const { offset } = item.grid;
	const [left, top] = [-offset.x * scale, -offset.y * scale];
	const [right, bottom] = [left + item.image.width * scale, top + item.image.height * scale];
	const place = toMap(item);
	return [place({ x: left, y: top }), place({ x: right, y: top }), place({ x: right, y: bottom }), place({ x: left, y: bottom })];
};

export interface Box { minX: number; minY: number; maxX: number; maxY: number }

export const getBox = (points: Vector2[]): Box => points.reduce((box, { x, y }) => ({
	minX: Math.min(box.minX, x),
	minY: Math.min(box.minY, y),
	maxX: Math.max(box.maxX, x),
	maxY: Math.max(box.maxY, y)
}), { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity });

export const getCorners = ({ minX, minY, maxX, maxY }: Box): Vector2[] => [
	{ x: minX, y: minY },
	{ x: maxX, y: minY },
	{ x: maxX, y: maxY },
	{ x: minX, y: maxY }
];

/** Points on a curve with one or two control points. The weight is only for conics, which are how circles are saved. */
const sampleCurve = (start: Vector2, controls: Vector2[], end: Vector2, weight = 1) =>
	Array.from({ length: curveSteps }, (_, index): Vector2 => {
		const t = (index + 1) / curveSteps;
		const u = 1 - t;
		const weights = controls.length === 1
			? [u * u, 2 * u * t * weight, t * t]
			: [u ** 3, 3 * u * u * t, 3 * u * t * t, t ** 3];
		const points = [start, ...controls, end];
		const total = weights.reduce((sum, value) => sum + value, 0);
		return {
			x: points.reduce((sum, point, i) => sum + point.x * weights[i]!, 0) / total,
			y: points.reduce((sum, point, i) => sum + point.y * weights[i]!, 0) / total
		};
	});

const tracePath = (commands: PathCommand[]) => {
	const contours: Vector2[][] = [];
	let contour: Vector2[] = [];
	const add = (...points: Vector2[]) => {
		if (contour.length === 0)
			contours.push(contour);
		contour.push(...points);
	};
	for (const command of commands) {
		const last = contour[contour.length - 1] ?? { x: 0, y: 0 };
		switch (command[0]) {
			case Command.MOVE:
				contour = [];
				add({ x: command[1], y: command[2] });
				break;
			case Command.LINE:
				add({ x: command[1], y: command[2] });
				break;
			case Command.QUAD:
				add(...sampleCurve(last, [{ x: command[1], y: command[2] }], { x: command[3], y: command[4] }));
				break;
			case Command.CONIC:
				add(...sampleCurve(last, [{ x: command[1], y: command[2] }], { x: command[3], y: command[4] }, command[5]));
				break;
			case Command.CUBIC:
				add(...sampleCurve(last, [{ x: command[1], y: command[2] }, { x: command[3], y: command[4] }], { x: command[5], y: command[6] }));
				break;
			case Command.CLOSE: {
				// What follows without a move starts where this contour started
				const start = contour[0];
				if (start !== undefined) {
					add(start);
					contour = [];
				}
				break;
			}
		}
	}
	return contours;
};

/** A smooth line through all points, which is straight without tension */
const traceCurve = (points: Vector2[], tension: number, isClosed: boolean) => {
	if (tension === 0 || points.length < 3)
		return points;
	// Always an index in the list, as there are at least three points
	const at = (index: number) => isClosed
		? points[(index + points.length) % points.length]!
		: points[Math.min(points.length - 1, Math.max(0, index))]!;
	const distance = (a: Vector2, b: Vector2) => Math.hypot(b.x - a.x, b.y - a.y);

	/** The control points before and after a point */
	const getControls = (index: number): [Vector2, Vector2] => {
		const [previous, point, next] = [at(index - 1), at(index), at(index + 1)];
		const before = distance(previous, point);
		const after = distance(point, next);
		const total = before + after || 1;
		const [x, y] = [(next.x - previous.x) * tension / total, (next.y - previous.y) * tension / total];
		return [{ x: point.x - x * before, y: point.y - y * before }, { x: point.x + x * after, y: point.y + y * after }];
	};
	const result = [at(0)];
	for (let index = 0; index < points.length - (isClosed ? 0 : 1); index++)
		result.push(...sampleCurve(at(index), [getControls(index)[1], getControls(index + 1)[0]], at(index + 1)));
	return result;
};

const traceShape = ({ shapeType, width, height }: Shape): Vector2[] => {
	const round = (radiusX: number, radiusY: number, corners: number) => Array.from({ length: corners }, (_, index) => {
		const angle = index / corners * Math.PI * 2;
		return { x: Math.sin(angle) * radiusX, y: -Math.cos(angle) * radiusY };
	});
	switch (shapeType) {
		case "RECTANGLE":
			return getCorners({ minX: 0, minY: 0, maxX: width, maxY: height });
		case "TRIANGLE":
			return [{ x: 0, y: 0 }, { x: width / 2, y: height }, { x: -width / 2, y: height }];
		case "CIRCLE":
			return round(width / 2, height / 2, 96);
		case "HEXAGON":
			return round(Math.min(width, height) / 2, Math.min(width, height) / 2, 6);
		default:
			return [];
	}
};

export const getOutline = (item: Drawing): Outline => {
	if (isShape(item))
		return { contours: [traceShape(item)], isClosed: true, fillRule: "nonzero" };
	if (isPath(item))
		return { contours: tracePath(item.commands), isClosed: false, fillRule: item.fillRule === "nonzero" ? "nonzero" : "evenodd" };
	if (isLine(item))
		return { contours: [[item.startPosition, item.endPosition]], isClosed: false, fillRule: "nonzero" };
	const isClosed = item.style.closed ?? item.style.fillOpacity > 0;
	return { contours: [traceCurve(item.points, item.style.tension, isClosed)], isClosed, fillRule: "nonzero" };
};

/** Whether a point on the map is inside a drawing. A shape which is not closed counts as if it were. The edge counts too, with some tolerance. */
export const isInside = (item: Drawing, { x, y }: Vector2, tolerance: number) => {
	const { contours, fillRule } = getOutline(item);
	const place = toMap(item);
	let winding = 0;
	let crossings = 0;
	for (const contour of contours) {
		const points = contour.map(place);
		for (const [index, a] of points.entries()) {
			const b = points[(index + 1) % points.length]!;
			const [width, height] = [b.x - a.x, b.y - a.y];
			const along = ((x - a.x) * width + (y - a.y) * height) / (width ** 2 + height ** 2 || 1);
			const nearest = Math.min(1, Math.max(0, along));
			if (Math.hypot(a.x + width * nearest - x, a.y + height * nearest - y) <= tolerance)
				return true;
			// Count the edges to the right of the point
			if ((a.y <= y) !== (b.y <= y) && a.x + (y - a.y) / height * width > x) {
				crossings++;
				winding += height > 0 ? 1 : -1;
			}
		}
	}
	return fillRule === "evenodd" ? crossings % 2 !== 0 : winding !== 0;
};

/** All points of a drawing on the map */
export const getMapPoints = (item: Drawing) => getOutline(item).contours.flat().map(toMap(item));

/** The points which Owlbear saved for a path, which includes the control points of its curves */
const getRawPoints = (item: Drawing) => isPath(item)
	? item.commands.flatMap((command) => {
			const values = command.slice(1, command[0] === Command.CONIC ? 5 : undefined);
			return Array.from({ length: values.length / 2 }, (_, index) => ({ x: values[index * 2]!, y: values[index * 2 + 1]! }));
		})
	: getOutline(item).contours.flat();

/** Whether a drawing ends up in the same place as in Owlbear, so that a shape which is read wrong is noticed */
export const matchesBounds = (item: Drawing, { min, max }: BoundingBox, tolerance: number) => {
	const place = toMap(item);
	const outline = getOutline(item).contours.flat();
	const raw = getRawPoints(item);
	const margin = tolerance + item.style.strokeWidth * Math.max(Math.abs(item.scale.x), Math.abs(item.scale.y));
	// Owlbear may measure the shape itself, or the corners of its box after they are rotated
	return [outline, raw, getCorners(getBox(outline)), getCorners(getBox(raw))].some((points) => {
		const box = getBox(points.map(place));
		return [box.minX - min.x, box.minY - min.y, box.maxX - max.x, box.maxY - max.y].every(difference => Math.abs(difference) <= margin);
	});
};

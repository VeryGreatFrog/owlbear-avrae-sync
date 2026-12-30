/* Finds places on the map for new tokens, close to a point and not on top of anything else */
import type { Vector2 } from "@owlbear-rodeo/sdk";
import type { Box } from "../map/MapOutlines";
import OBR from "@owlbear-rodeo/sdk";
import { intersect, isEmpty } from "../map/MapFrames";

// How many cells to look in each direction
const searchCells = 40;
// Tokens next to each other share an edge, which is no overlap
const edgeTolerance = 0.05;

const getSteps = () => {
	const range = Array.from({ length: searchCells * 2 + 1 }, (_, index) => index - searchCells);
	return range.flatMap(y => range.map(x => ({ x, y }))).sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y));
};

/**
 * Get the middle for each token, in the same order. The sizes are in whole cells.
 * There is none for tokens which don't fit anywhere near.
 */
export const findFreeSpots = async (near: Vector2, sizes: number[], taken: Box[], dpi: number) => {
	const isSquare = await OBR.scene.grid.getType() === "SQUARE";
	const boxes = [...taken];
	const steps = getSteps();
	const isFree = (box: Box) => !boxes.some(other => !isEmpty(intersect(box, other)));

	const findSpot = async (size: number) => {
		// Tokens which are an even number of squares wide have their middle on a corner
		const snap = async (point: Vector2) => OBR.scene.grid.snapPosition(point, 1, isSquare && size % 2 === 0, !isSquare || size % 2 === 1);
		const start = await snap(near);
		const half = dpi * (size / 2 - edgeTolerance);
		for (const step of steps) {
			const point = { x: start.x + step.x * dpi, y: start.y + step.y * dpi };
			// Whole squares away is always on a square grid again, but not on other grids
			const { x, y } = isSquare ? point : await snap(point);
			const box = { minX: x - half, minY: y - half, maxX: x + half, maxY: y + half };
			if (isFree(box)) {
				boxes.push(box);
				return { x, y };
			}
		}
		return undefined;
	};

	// One at a time, as every token takes a place
	const spots: (Vector2 | undefined)[] = [];
	for (const size of sizes)
		spots.push(await findSpot(size));
	return spots;
};

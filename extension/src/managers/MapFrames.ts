/* Decides which part of the map is in a picture, and how large the picture is */
import type { Box } from "./MapOutlines";
import { getBox, getCorners } from "./MapOutlines";

const maxSize = 2048;
const maxCellSize = 120;
// Tokens are small when at least this many of them would fit next to each other on the map
const smallTokenCount = 20;
// How much of the map is around the tokens in a close-up, and how much it shows at least
const closeUpMarginCells = 1.5;
const closeUpMinCells = 8;
// A close-up which shows more of the map than this is not worth a second picture
const closeUpMaxPart = 0.65;
// How much a personal picture shows on each side of the token
const personalMarginCells = 8;

export const intersect = (a: Box, b: Box): Box => ({
	minX: Math.max(a.minX, b.minX),
	minY: Math.max(a.minY, b.minY),
	maxX: Math.min(a.maxX, b.maxX),
	maxY: Math.min(a.maxY, b.maxY)
});

export const isEmpty = ({ minX, minY, maxX, maxY }: Box) => !(maxX > minX && maxY > minY);

/** The whole pixels of the picture of an area, and where they are on the map */
export const getFrame = (view: Box, dpi: number) => {
	const scale = Math.min(maxSize / Math.max(view.maxX - view.minX, view.maxY - view.minY), maxCellSize / dpi);
	return {
		view,
		scale,
		width: Math.max(1, Math.round((view.maxX - view.minX) * scale)),
		height: Math.max(1, Math.round((view.maxY - view.minY) * scale)),
		transform: new DOMMatrix([scale, 0, 0, scale, -view.minX * scale, -view.minY * scale])
	};
};

/** Make a range at least this long, without leaving the limits */
const widen = (min: number, max: number, length: number, lowest: number, highest: number): [number, number] => {
	const size = Math.min(Math.max(max - min, length), highest - lowest);
	const start = Math.min(Math.max((min + max - size) / 2, lowest), highest - size);
	return [start, start + size];
};

/**
 * The area around the tokens, when they are too small to see in the picture of the whole map.
 * Only give this tokens which players can see, as the edges of the area show where they are.
 */
export const getCloseUp = (tokens: Box[], whole: Box, dpi: number): Box | undefined => {
	if (tokens.length === 0)
		return undefined;
	const wholeSize = Math.max(whole.maxX - whole.minX, whole.maxY - whole.minY);
	const smallest = Math.min(...tokens.map(({ minX, minY, maxX, maxY }) => Math.max(maxX - minX, maxY - minY)));
	if (smallest * smallTokenCount > wholeSize)
		return undefined;

	const { minX, minY, maxX, maxY } = getBox(tokens.flatMap(getCorners));
	const margin = dpi * closeUpMarginCells * 2;
	const [width, height] = [maxX - minX + margin, maxY - minY + margin];
	// A long and narrow picture would be tiny on a phone
	const shortest = Math.max(width / 2, height / 2, dpi * closeUpMinCells);
	const [left, right] = widen(minX, maxX, Math.max(width, shortest), whole.minX, whole.maxX);
	const [top, bottom] = widen(minY, maxY, Math.max(height, shortest), whole.minY, whole.maxY);
	return Math.max(right - left, bottom - top) <= wholeSize * closeUpMaxPart
		? { minX: left, minY: top, maxX: right, maxY: bottom }
		: undefined;
};

/** The area around one token, with the token in the middle unless it is near an edge of the map */
export const getSurroundings = ({ minX, minY, maxX, maxY }: Box, whole: Box, dpi: number): Box => {
	const size = Math.max(maxX - minX, maxY - minY) + dpi * personalMarginCells * 2;
	const [left, right] = widen(minX, maxX, size, whole.minX, whole.maxX);
	const [top, bottom] = widen(minY, maxY, size, whole.minY, whole.maxY);
	return { minX: left, minY: top, maxX: right, maxY: bottom };
};

/*
 * Draws the scene as the players see it. Owlbear can not make a picture of the map, so this draws its items again.
 * The picture must never show more than Owlbear shows to players. When that is not certain, no picture is made at all.
 */
import type { BoundingBox, GridColor, GridLineType, GridType, Image, Item, Label, Layer, Metadata, Text, TextContent, Vector2 } from "@owlbear-rodeo/sdk";
import type { Box, Drawing } from "./MapOutlines";
import { isEffect, isImage, isLabel, isLight, isLine, isText } from "@owlbear-rodeo/sdk";
import { getPluginId } from "../helper";
import { getBox, getCorners, getMapPoints, getOutline, isDrawing, matchesBounds, toMap } from "./MapOutlines";

export interface MapScene {
	/** The items which everyone in the room has */
	items: Item[];
	/** The items which only exist for this player, where extensions put their dynamic fog */
	localItems: Item[];
	metadata: Metadata;
	/** Where Owlbear says the drawings in the fog are, by item ID */
	fogBounds: Map<string, BoundingBox>;
	fog: { isFilled: boolean; color: string };
	/** The tokens of everyone in the initiative, which a close-up is about */
	combatantIds: Set<string>;
	/** The tokens whose turn it is */
	currentTurnIds: Set<string>;
	/** The tokens of one character, for a picture of only the area around it */
	centerIds?: Set<string>;
	/** Get how far tokens are from another one, by item ID */
	measure: (from: Image, others: Image[]) => Promise<Map<string, string>>;
	grid: { dpi: number; type: GridType; color: GridColor; opacity: number; lineType: GridLineType };
}

/** Why there is no picture, in words for the GM */
export class MapUnavailableError extends Error {}

/** Players can not see the token to center on, or there is none. These have to look the same to them. */
export class TokenNotVisibleError extends Error {}

// The layers below the fog, from bottom to top. Everything above the fog is left out.
const layers: Layer[] = ["MAP", "GRID", "DRAWING", "PROP", "MOUNT", "CHARACTER", "ATTACHMENT", "NOTE", "TEXT"];
// The extensions which decide per moment what players can see
const dynamicFogIds = ["rodeo.owlbear.dynamic-fog/", "com.battle-system.smoke/"];
const isOwnMarker = (item: Item) => item.metadata[getPluginId("metadata")] !== undefined;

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
const loadTimeoutMs = 15_000;
const background = "#1b1b1f";

/** Whether players can see an item. Something on a hidden token is hidden as well, whatever it says itself. */
const isVisible = (item: Item, items: Map<string, Item>) => {
	const checked = new Set<string>();
	let current: Item | undefined = item;
	while (current?.visible) {
		if (current.attachedTo === undefined)
			return true;
		if (checked.has(current.id))
			return false;
		checked.add(current.id);
		current = items.get(current.attachedTo);
	}
	return false;
};

const usesDynamicFog = (metadata: Metadata) => Object.keys(metadata).some(key => dynamicFogIds.some(id => key.startsWith(id)));

/** Refuse the scenes in which players may see less than what can be read from the scene */
const checkFog = ({ items, localItems, metadata }: MapScene) => {
	if (usesDynamicFog(metadata) || items.some(item => usesDynamicFog(item.metadata)) || [...items, ...localItems].some(isLight))
		throw new MapUnavailableError("This scene uses dynamic fog, which can't be shown in Discord. Only Owlbear's own fog works.");
	if (items.some(isEffect) || localItems.some(item => isEffect(item) && (item.layer === "FOG" || item.layer === "POST_PROCESS")))
		throw new MapUnavailableError("This scene has special effects which could hide something, so it can't be shown in Discord.");
	// Other extensions can put their own fog on the map of each player
	if (localItems.some(item => item.layer === "FOG" && !["WALL", "LIGHT"].includes(item.type)))
		throw new MapUnavailableError("Another extension adds its own fog to this scene, so it can't be shown in Discord.");
};

// Images are the same for every picture, so only load the ones which are new
let imageCache = new Map<string, Promise<HTMLImageElement>>();

const loadImage = async (url: string) => {
	const response = await fetch(url, { signal: AbortSignal.timeout(loadTimeoutMs) });
	if (!response.ok)
		throw new Error(`Status ${response.status}`);
	// Drawing the address itself would not allow reading the picture afterwards
	const objectUrl = URL.createObjectURL(await response.blob());
	try {
		return await new Promise<HTMLImageElement>((resolve, reject) => {
			const image = new Image();
			image.onload = () => resolve(image);
			image.onerror = () => reject(new Error("Not an image"));
			image.src = objectUrl;
		});
	}
	finally {
		URL.revokeObjectURL(objectUrl);
	}
};

const loadImages = async (items: Image[]) => {
	const previous = imageCache;
	imageCache = new Map(items.map(({ image }) => [image.url, previous.get(image.url) ?? loadImage(image.url)]));
	const cache = imageCache;
	const loaded = new Map<string, HTMLImageElement>();
	await Promise.all(items.map(async (item) => {
		const { url } = item.image;
		try {
			loaded.set(url, await cache.get(url)!);
		}
		catch (error) {
			console.error("Could not load an image for the map", url, error);
			cache.delete(url);
			// An image can cover something which players should not see. The markers of this extension never do.
			if (!isOwnMarker(item)) {
				throw new MapUnavailableError(item.image.mime.startsWith("video/")
					? "Animated maps and tokens can't be shown in Discord."
					: `The image of "${item.name}" could not be loaded.`);
			}
		}
	}));
	return loaded;
};

const createCanvas = (width: number, height: number) => {
	const canvas = document.createElement("canvas");
	canvas.width = width;
	canvas.height = height;
	const context = canvas.getContext("2d");
	if (!context)
		throw new Error("This browser can't draw the map");
	return { canvas, context };
};

const getImageCorners = (item: Image, dpi: number): Vector2[] => {
	const scale = dpi / item.grid.dpi;
	const { offset } = item.grid;
	const [left, top] = [-offset.x * scale, -offset.y * scale];
	const [right, bottom] = [left + item.image.width * scale, top + item.image.height * scale];
	return [{ x: left, y: top }, { x: right, y: top }, { x: right, y: bottom }, { x: left, y: bottom }].map(toMap(item));
};

const traceDrawing = (context: CanvasRenderingContext2D, item: Drawing) => {
	const { contours, isClosed, fillRule } = getOutline(item);
	context.beginPath();
	for (const contour of contours) {
		contour.forEach(({ x, y }, index) => index === 0 ? context.moveTo(x, y) : context.lineTo(x, y));
		if (isClosed)
			context.closePath();
	}
	return fillRule;
};

const drawText = (context: CanvasRenderingContext2D, { type, plainText, richText, style, width, height }: TextContent, onMeasure?: (width: number, height: number) => void) => {
	type Node = TextContent["richText"][number];
	const flatten = (node: Node): string => "text" in node ? node.text : node.children.map(flatten).join(node.children.some(child => "children" in child) ? "\n" : "");
	const text = type === "RICH" ? richText.map(flatten).join("\n") : plainText;
	if (text.trim() === "")
		return;

	context.font = `${style.fontWeight} ${style.fontSize}px "${style.fontFamily}", Roboto, Arial, sans-serif`;
	const maxWidth = width === "AUTO" ? Infinity : width - style.padding * 2;
	const lines = text.split("\n").flatMap((paragraph) => {
		const wrapped = [""];
		for (const word of paragraph.split(" ")) {
			const line = wrapped[wrapped.length - 1];
			const extended = line === "" ? word : `${line} ${word}`;
			if (line !== "" && context.measureText(extended).width > maxWidth)
				wrapped.push(word);
			else
				wrapped[wrapped.length - 1] = extended;
		}
		return wrapped;
	});
	const lineHeight = style.fontSize * (style.lineHeight || 1.2);
	const boxWidth = width === "AUTO" ? Math.max(...lines.map(line => context.measureText(line).width)) + style.padding * 2 : width;
	const boxHeight = height === "AUTO" ? lines.length * lineHeight + style.padding * 2 : height;
	onMeasure?.(boxWidth, boxHeight);

	const x = { LEFT: style.padding, CENTER: boxWidth / 2, RIGHT: boxWidth - style.padding }[style.textAlign];
	const free = boxHeight - style.padding * 2 - lines.length * lineHeight;
	const top = style.padding + { TOP: 0, MIDDLE: free / 2, BOTTOM: free }[style.textAlignVertical];
	context.textAlign = style.textAlign.toLowerCase() as CanvasTextAlign;
	context.textBaseline = "middle";
	context.lineJoin = "round";
	lines.forEach((line, index) => {
		const y = top + (index + 0.5) * lineHeight;
		if (style.strokeWidth > 0) {
			context.globalAlpha = style.strokeOpacity;
			context.strokeStyle = style.strokeColor;
			context.lineWidth = style.strokeWidth * 2;
			context.strokeText(line, x, y);
		}
		context.globalAlpha = style.fillOpacity;
		context.fillStyle = style.fillColor;
		context.fillText(line, x, y);
	});
};

const drawLabel = (context: CanvasRenderingContext2D, item: Label) => {
	const { style } = item;
	drawText(context, item.text, (width, height) => {
		const pointer = style.pointerHeight ?? 0;
		const [x, y] = {
			UP: [-width / 2, pointer],
			DOWN: [-width / 2, -height - pointer],
			LEFT: [pointer, -height / 2],
			RIGHT: [-width - pointer, -height / 2]
		}[style.pointerDirection ?? "DOWN"];
		context.translate(x, y);
		context.globalAlpha = style.backgroundOpacity;
		context.fillStyle = style.backgroundColor;
		context.beginPath();
		context.roundRect(0, 0, width, height, style.cornerRadius);
		context.fill();
	});
};

/** The name of a token and its distance, below it. Owlbear changes its size with the zoom, so this is not an exact copy. */
const drawTokenName = (context: CanvasRenderingContext2D, item: Image, dpi: number, distance?: string) => {
	const name = [item.text.plainText.trim(), distance ?? ""].filter(part => part !== "").join(" · ");
	if (name === "")
		return;
	const [topLeft, , bottomRight, bottomLeft] = getImageCorners(item, dpi);
	// A rotated token still looks as high as before, as most are round
	const tokenHeight = Math.hypot(bottomLeft.x - topLeft.x, bottomLeft.y - topLeft.y);
	const fontSize = dpi * 0.17;
	context.font = `500 ${fontSize}px Roboto, Arial, sans-serif`;
	const width = context.measureText(name).width + fontSize * 0.7;
	context.translate((topLeft.x + bottomRight.x) / 2, (topLeft.y + bottomRight.y + tokenHeight) / 2 + fontSize * 0.1);
	context.fillStyle = "rgb(20 20 26 / .75)";
	context.beginPath();
	context.roundRect(-width / 2, 0, width, fontSize * 1.3, fontSize * 0.3);
	context.fill();
	context.fillStyle = "white";
	context.textAlign = "center";
	context.textBaseline = "middle";
	context.fillText(name, 0, fontSize * 0.68);
};

const drawGrid = (context: CanvasRenderingContext2D, { minX, minY, maxX, maxY }: Box, { dpi, type, color, opacity, lineType }: MapScene["grid"], scale: number) => {
	// Other grids are often part of the map, and a wrong grid is worse than none
	if (type !== "SQUARE" || opacity === 0 || dpi <= 0)
		return;
	// At most one pixel of the picture, and less when the cells are small. The line width of the scene is too thick on a phone.
	const width = Math.min(1, Math.max(0.4, dpi * scale / 100)) / scale;
	context.globalAlpha = opacity;
	context.strokeStyle = { DARK: "black", LIGHT: "white", HIGHLIGHT: "white" }[color] ?? color;
	context.lineWidth = width;
	context.setLineDash({ SOLID: [], DASHED: [dpi / 8, dpi / 8], DOTTED: [dpi / 50, dpi / 25] }[lineType]);
	context.beginPath();
	for (let x = Math.ceil(minX / dpi) * dpi; x <= maxX; x += dpi) {
		context.moveTo(x, minY);
		context.lineTo(x, maxY);
	}
	for (let y = Math.ceil(minY / dpi) * dpi; y <= maxY; y += dpi) {
		context.moveTo(minX, y);
		context.lineTo(maxX, y);
	}
	context.stroke();
};

const drawItem = (context: CanvasRenderingContext2D, item: Item, dpi: number, images: Map<string, HTMLImageElement>) => {
	context.translate(item.position.x, item.position.y);
	context.rotate(item.rotation * Math.PI / 180);
	context.scale(item.scale.x, item.scale.y);
	if (isImage(item)) {
		const image = images.get(item.image.url);
		if (!image)
			return;
		const scale = dpi / item.grid.dpi;
		context.scale(scale, scale);
		context.drawImage(image, -item.grid.offset.x, -item.grid.offset.y, item.image.width, item.image.height);
	}
	else if (isText(item)) {
		drawText(context, (item as Text).text);
	}
	else if (isLabel(item)) {
		drawLabel(context, item);
	}
	else if (isDrawing(item)) {
		const fillRule = traceDrawing(context, item);
		if (!isLine(item) && item.style.fillOpacity > 0) {
			context.globalAlpha = item.style.fillOpacity;
			context.fillStyle = item.style.fillColor;
			context.fill(fillRule);
		}
		if (item.style.strokeOpacity > 0 && item.style.strokeWidth > 0) {
			context.globalAlpha = item.style.strokeOpacity;
			context.strokeStyle = item.style.strokeColor;
			context.lineWidth = item.style.strokeWidth;
			context.setLineDash(item.style.strokeDash);
			context.stroke();
		}
	}
};

/** In the fog, "visible" means that a drawing is fog. Drawings which are not visible are the parts the GM revealed. */
const readFog = ({ items, fogBounds, fog, grid }: MapScene) => {
	const matches = (item: Drawing) => {
		const bounds = fogBounds.get(item.id);
		return bounds !== undefined && matchesBounds(item, bounds, grid.dpi * 0.1);
	};
	const fogItems = items.filter(item => item.layer === "FOG");
	const covers = fogItems.filter(item => item.visible && !isText(item) && !isLabel(item));
	if (!covers.every(item => isDrawing(item) && matches(item)))
		throw new MapUnavailableError("This scene has fog in a shape that can't be read, so it can't be shown in Discord.");
	// Without a reveal which can be read, that part just stays in the fog
	const reveals = fog.isFilled
		? fogItems.filter((item): item is Drawing => !item.visible && isDrawing(item) && !isLine(item) && item.style.fillOpacity > 0 && matches(item))
		: [];
	return { covers: covers as Drawing[], reveals };
};

const drawFog = (width: number, height: number, transform: DOMMatrix, { fog }: MapScene, { covers, reveals }: ReturnType<typeof readFog>) => {
	const { canvas, context } = createCanvas(width, height);
	const place = (target: CanvasRenderingContext2D, item: Item) => {
		target.setTransform(transform);
		target.translate(item.position.x, item.position.y);
		target.rotate(item.rotation * Math.PI / 180);
		target.scale(item.scale.x, item.scale.y);
	};
	if (fog.isFilled)
		context.fillRect(0, 0, width, height);

	const reveal = createCanvas(width, height);
	for (const item of reveals) {
		reveal.context.setTransform(1, 0, 0, 1, 0, 0);
		reveal.context.clearRect(0, 0, width, height);
		place(reveal.context, item);
		reveal.context.globalCompositeOperation = "source-over";
		reveal.context.fill(traceDrawing(reveal.context, item));
		// The outline of a reveal can still be fog
		reveal.context.globalCompositeOperation = "destination-out";
		reveal.context.lineWidth = item.style.strokeWidth;
		if (item.style.strokeWidth > 0)
			reveal.context.stroke();
		context.globalCompositeOperation = "destination-out";
		context.drawImage(reveal.canvas, 0, 0);
	}

	// Fog goes over what is revealed, as their order in Owlbear is not certain
	context.globalCompositeOperation = "source-over";
	for (const item of covers) {
		context.save();
		place(context, item);
		const fillRule = traceDrawing(context, item);
		if (!isLine(item))
			context.fill(fillRule);
		context.lineWidth = item.style.strokeWidth;
		if (item.style.strokeWidth > 0)
			context.stroke();
		context.restore();
	}

	// It is transparent for the GM only, so ignore the opacity of the color
	context.globalCompositeOperation = "source-atop";
	context.fillStyle = fog.color;
	context.fillRect(0, 0, width, height);
	return canvas;
};

/** Whether any part of an area on the map is covered. The outer edge does not count, as tokens often stand right next to the fog. */
const createFogCheck = (fogCanvas: HTMLCanvasElement, view: Box, scale: number) => {
	const { width, height } = fogCanvas;
	const { data } = fogCanvas.getContext("2d")!.getImageData(0, 0, width, height);
	return ({ minX, minY, maxX, maxY }: Box) => {
		const edge = Math.min(maxX - minX, maxY - minY) * 0.1;
		const toPixel = (value: number, start: number) => Math.round((value - start) * scale);
		const [left, right] = [toPixel(minX + edge, view.minX), toPixel(maxX - edge, view.minX)];
		const [top, bottom] = [toPixel(minY + edge, view.minY), toPixel(maxY - edge, view.minY)];
		// Nothing outside of the picture is known to be free of fog
		if (left < 0 || top < 0 || right > width || bottom > height)
			return true;
		for (let y = top; y < bottom; y++) {
			for (let x = left; x < right; x++) {
				if (data[(y * width + x) * 4 + 3] > 0)
					return true;
			}
		}
		return false;
	};
};

const intersect = (a: Box, b: Box): Box => ({
	minX: Math.max(a.minX, b.minX),
	minY: Math.max(a.minY, b.minY),
	maxX: Math.min(a.maxX, b.maxX),
	maxY: Math.min(a.maxY, b.maxY)
});
const isEmpty = ({ minX, minY, maxX, maxY }: Box) => !(maxX > minX && maxY > minY);

/** The whole pixels of the picture of an area, and where they are on the map */
const getFrame = (view: Box, dpi: number) => {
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
const getCloseUp = (tokens: Box[], whole: Box, dpi: number): Box | undefined => {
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
const getSurroundings = ({ minX, minY, maxX, maxY }: Box, whole: Box, dpi: number): Box => {
	const size = Math.max(maxX - minX, maxY - minY) + dpi * personalMarginCells * 2;
	const [left, right] = widen(minX, maxX, size, whole.minX, whole.maxX);
	const [top, bottom] = widen(minY, maxY, size, whole.minY, whole.maxY);
	return { minX: left, minY: top, maxX: right, maxY: bottom };
};

export interface MapPictures {
	/** The whole map, or the area around one character when the scene has one to center on */
	whole: HTMLCanvasElement;
	/** Only when the tokens are hard to see in the whole map, and are close enough together */
	closeUp?: HTMLCanvasElement;
	distances?: MapDistances;
	/** Where the tokens are which players can see, to notice when one has moved. Nothing in it tells about other tokens. */
	positions: string;
}

/** How far the tokens are from the one whose turn it is, from near to far */
export interface MapDistances {
	from: string;
	to: { name: string; distance: string }[];
}

/** Without a label, a token may have a name which only the GM is meant to know, so only use what is on the map */
const getLabel = (item: Image) => item.text.plainText.trim();

/** Measure from the token whose turn it is. Only give this tokens which players can see, as distances tell where the others are. */
const getDistances = async (tokens: Image[], { currentTurnIds, measure }: MapScene) => {
	const current = tokens.filter(item => currentTurnIds.has(item.id));
	// With more tokens for one turn, it is not clear which one to measure from
	if (current.length !== 1)
		return { byId: new Map<string, string>() };
	const [from] = current;
	const others = tokens.filter(item => item !== from);
	const byId = await measure(from, others);
	const to = others
		.filter(item => getLabel(item) !== "" && byId.has(item.id))
		.map(item => ({ name: getLabel(item), distance: byId.get(item.id)! }))
		.sort((a, b) => Number.parseFloat(a.distance) - Number.parseFloat(b.distance) || a.name.localeCompare(b.name));
	return { byId, distances: to.length > 0 ? { from: getLabel(from), to } : undefined };
};

/** Where characters and mounts are, as text which can be compared */
export const describePositions = (items: Item[]) => JSON.stringify(items
	.filter(({ layer }) => layer === "CHARACTER" || layer === "MOUNT")
	.map(({ id, position }) => `${id} ${Math.round(position.x)} ${Math.round(position.y)}`)
	.sort());

/** Draw the scene as a player sees it. Throws a MapUnavailableError when that can not be done safely. */
export const drawMap = async (scene: MapScene, withCloseUp = false): Promise<MapPictures> => {
	const { items, grid, fog } = scene;
	checkFog(scene);
	const parts = readFog(scene);

	const byId = new Map(items.map(item => [item.id, item]));
	const visible = items
		.filter(item => layers.includes(item.layer) && isVisible(item, byId))
		.sort((a, b) => layers.indexOf(a.layer) - layers.indexOf(b.layer) || a.zIndex - b.zIndex);
	const maps = visible.filter((item): item is Image => item.layer === "MAP" && isImage(item));
	if (maps.length === 0)
		throw new MapUnavailableError("There is no map in this scene that players can see.");

	let view = getBox(maps.flatMap(item => getImageCorners(item, grid.dpi)));
	if (fog.isFilled) {
		// The size of the picture must not give away how large the map is below the fog
		const revealed = parts.reveals.map(item => intersect(getBox(getMapPoints(item)), view)).filter(box => !isEmpty(box));
		if (revealed.length === 0)
			throw new MapUnavailableError("The whole map is covered in fog.");
		view = getBox(revealed.flatMap(getCorners));
		const margin = grid.dpi / 4;
		view = { minX: view.minX - margin, minY: view.minY - margin, maxX: view.maxX + margin, maxY: view.maxY + margin };
	}

	const images = await loadImages(visible.filter(isImage));
	const wholeFrame = getFrame(view, grid.dpi);
	const wholeFog = drawFog(wholeFrame.width, wholeFrame.height, wholeFrame.transform, scene, parts);
	const hasFog = createFogCheck(wholeFog, view, wholeFrame.scale);
	// Without markers and maps, and without everything which is at least partly in the fog
	const clearTokens = visible.filter((item): item is Image =>
		item.layer !== "MAP" && isImage(item) && !isOwnMarker(item) && !hasFog(getBox(getImageCorners(item, grid.dpi))));
	const characters = clearTokens.filter(item => item.layer === "CHARACTER");
	const { byId: distanceById, distances } = await getDistances(characters, scene);
	const positions = describePositions(clearTokens);
	const firstAboveGrid = visible.findIndex(item => layers.indexOf(item.layer) > layers.indexOf("GRID"));
	const gridIndex = firstAboveGrid === -1 ? visible.length : firstAboveGrid;

	const drawFrame = ({ view, scale, width, height, transform }: ReturnType<typeof getFrame>, fogCanvas: HTMLCanvasElement) => {
		const { canvas, context } = createCanvas(width, height);
		context.fillStyle = background;
		context.fillRect(0, 0, width, height);

		const draw = (action: () => void) => {
			context.save();
			context.setTransform(transform);
			action();
			context.restore();
		};
		visible.slice(0, gridIndex).forEach(item => draw(() => drawItem(context, item, grid.dpi, images)));
		draw(() => drawGrid(context, view, grid, scale));
		visible.slice(gridIndex).forEach(item => draw(() => drawItem(context, item, grid.dpi, images)));
		// The name is outside of the token, so that of a token in the fog could stick out of it
		clearTokens.forEach(item => draw(() => drawTokenName(context, item, grid.dpi, distanceById.get(item.id))));
		context.drawImage(fogCanvas, 0, 0);
		return canvas;
	};

	const { centerIds } = scene;
	if (centerIds) {
		// Only look at tokens which are not in the fog, as the picture would tell where the others are
		const center = characters.find(item => centerIds.has(item.id));
		if (!center)
			throw new TokenNotVisibleError("Players can't see this token.");
		const area = getFrame(getSurroundings(getBox(getImageCorners(center, grid.dpi)), view, grid.dpi), grid.dpi);
		return { whole: drawFrame(area, drawFog(area.width, area.height, area.transform, scene, parts)), distances, positions };
	}

	const whole = drawFrame(wholeFrame, wholeFog);
	if (!withCloseUp)
		return { whole, distances, positions };
	const combatants = characters.filter(item => scene.combatantIds.has(item.id));
	const closeUp = getCloseUp((combatants.length > 0 ? combatants : characters).map(item => getBox(getImageCorners(item, grid.dpi))), view, grid.dpi);
	if (!closeUp)
		return { whole, distances, positions };
	const frame = getFrame(closeUp, grid.dpi);
	return { whole, distances, positions, closeUp: drawFrame(frame, drawFog(frame.width, frame.height, frame.transform, scene, parts)) };
};

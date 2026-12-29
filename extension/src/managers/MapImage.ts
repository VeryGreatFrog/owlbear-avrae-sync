/*
 * Draws the scene as the players see it. Owlbear can not make a picture of the map, so this draws its items again.
 * The picture must never show more than Owlbear shows to players. When that is not certain, no picture is made at all.
 */
import type { Image, Item, Layer } from "@owlbear-rodeo/sdk";
import type { MapScene } from "./MapScene";
import { isImage } from "@owlbear-rodeo/sdk";
import { createCanvas, drawGrid, drawItem, drawTokenName, getImageCorners } from "./MapCanvas";
import { checkFog, createFogCheck, drawFog, readFog } from "./MapFog";
import { getCloseUp, getFrame, getSurroundings, intersect, isEmpty } from "./MapFrames";
import { loadImages } from "./MapLoading";
import { getBox, getCorners, getMapPoints } from "./MapOutlines";
import { MapUnavailableError, TokenNotVisibleError } from "./MapScene";
import { isMarker } from "./Markers";

// The layers below the fog, from bottom to top. Everything above the fog is left out.
const layers: Layer[] = ["MAP", "GRID", "DRAWING", "PROP", "MOUNT", "CHARACTER", "ATTACHMENT", "NOTE", "TEXT"];
const background = "#1b1b1f";

/** Whether players can see an item. Something on a hidden token is hidden as well, whatever it says itself. */
export const isVisible = (item: Item, items: Map<string, Item>) => {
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
		item.layer !== "MAP" && isImage(item) && !isMarker(item) && !hasFog(getBox(getImageCorners(item, grid.dpi))));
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

/* Decides what players can not see. When that is not certain, there can't be a picture. */
import type { Item, Metadata } from "@owlbear-rodeo/sdk";
import type { Box, Drawing } from "./MapOutlines";
import type { MapScene } from "./MapScene";
import { isEffect, isLabel, isLight, isLine, isText } from "@owlbear-rodeo/sdk";
import { createCanvas, placeItem, traceDrawing } from "./MapCanvas";
import { isDrawing, matchesBounds } from "./MapOutlines";
import { MapUnavailableError } from "./MapScene";

// The extensions which decide per moment what players can see
const dynamicFogIds = ["rodeo.owlbear.dynamic-fog/", "com.battle-system.smoke/"];

const usesDynamicFog = (metadata: Metadata) => Object.keys(metadata).some(key => dynamicFogIds.some(id => key.startsWith(id)));

/** Refuse the scenes in which players may see less than what can be read from the scene */
export const checkFog = ({ items, localItems, metadata }: MapScene) => {
	if (usesDynamicFog(metadata) || items.some(item => usesDynamicFog(item.metadata)) || [...items, ...localItems].some(isLight))
		throw new MapUnavailableError("This scene uses dynamic fog, which can't be shown in Discord. Only Owlbear's own fog works.");
	if (items.some(isEffect) || localItems.some(item => isEffect(item) && (item.layer === "FOG" || item.layer === "POST_PROCESS")))
		throw new MapUnavailableError("This scene has special effects which could hide something, so it can't be shown in Discord.");
	// Other extensions can put their own fog on the map of each player
	if (localItems.some(item => item.layer === "FOG" && !["WALL", "LIGHT"].includes(item.type)))
		throw new MapUnavailableError("Another extension adds its own fog to this scene, so it can't be shown in Discord.");
};

/** In the fog, "visible" means that a drawing is fog. Drawings which are not visible are the parts the GM revealed. */
export const readFog = ({ items, fogBounds, fog, grid }: MapScene) => {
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

export const drawFog = (width: number, height: number, transform: DOMMatrix, { fog }: MapScene, { covers, reveals }: ReturnType<typeof readFog>) => {
	const { canvas, context } = createCanvas(width, height);
	const place = (target: CanvasRenderingContext2D, item: Item) => {
		target.setTransform(transform);
		placeItem(target, item);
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
export const createFogCheck = (fogCanvas: HTMLCanvasElement, view: Box, scale: number) => {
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
				if (data[(y * width + x) * 4 + 3]! > 0)
					return true;
			}
		}
		return false;
	};
};

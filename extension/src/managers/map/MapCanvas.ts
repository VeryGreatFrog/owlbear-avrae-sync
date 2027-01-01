import type { Item } from "@owlbear-rodeo/sdk";
import type { Box, Drawing } from "./MapOutlines";
import type { MapScene } from "./MapScene";
import { isImage, isLabel, isLine, isText } from "@owlbear-rodeo/sdk";
import { getOutline, isDrawing } from "./MapOutlines";
/* Draws the items of a scene on a canvas, as similar to Owlbear as possible */
import { drawLabel, drawText } from "./MapText";

export const createCanvas = (width: number, height: number) => {
	const canvas = document.createElement("canvas");
	canvas.width = width;
	canvas.height = height;
	const context = canvas.getContext("2d");
	if (!context)
		throw new Error("This browser can't draw the map");
	return { canvas, context };
};

export const traceDrawing = (context: CanvasRenderingContext2D, item: Drawing) => {
	const { contours, isClosed, fillRule } = getOutline(item);
	context.beginPath();
	for (const contour of contours) {
		contour.forEach(({ x, y }, index) => index === 0 ? context.moveTo(x, y) : context.lineTo(x, y));
		if (isClosed)
			context.closePath();
	}
	return fillRule;
};

/** Let what is drawn next be relative to an item, instead of to the map */
export const placeItem = (context: CanvasRenderingContext2D, { position, rotation, scale }: Item) => {
	context.translate(position.x, position.y);
	context.rotate(rotation * Math.PI / 180);
	context.scale(scale.x, scale.y);
};

export const drawGrid = (context: CanvasRenderingContext2D, { minX, minY, maxX, maxY }: Box, { dpi, type, color, opacity, lineType }: MapScene["grid"], scale: number) => {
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

export const drawItem = (context: CanvasRenderingContext2D, item: Item, dpi: number, images: Map<string, HTMLImageElement>) => {
	placeItem(context, item);
	if (isImage(item)) {
		const image = images.get(item.image.url);
		if (!image)
			return;
		const scale = dpi / item.grid.dpi;
		context.scale(scale, scale);
		context.drawImage(image, -item.grid.offset.x, -item.grid.offset.y, item.image.width, item.image.height);
	}
	else if (isText(item)) {
		drawText(context, item.text);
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

/* Draws the items of a scene on a canvas, as similar to Owlbear as possible */
import type { Image, Item, Label, LabelStyle, TextContent, Vector2 } from "@owlbear-rodeo/sdk";
import type { Box, Drawing } from "./MapOutlines";
import type { MapScene } from "./MapScene";
import { isImage, isLabel, isLine, isText } from "@owlbear-rodeo/sdk";
import { getOutline, isDrawing, toMap } from "./MapOutlines";

export const createCanvas = (width: number, height: number) => {
	const canvas = document.createElement("canvas");
	canvas.width = width;
	canvas.height = height;
	const context = canvas.getContext("2d");
	if (!context)
		throw new Error("This browser can't draw the map");
	return { canvas, context };
};

export const getImageCorners = (item: Image, dpi: number): [topLeft: Vector2, topRight: Vector2, bottomRight: Vector2, bottomLeft: Vector2] => {
	const scale = dpi / item.grid.dpi;
	const { offset } = item.grid;
	const [left, top] = [-offset.x * scale, -offset.y * scale];
	const [right, bottom] = [left + item.image.width * scale, top + item.image.height * scale];
	const place = toMap(item);
	return [place({ x: left, y: top }), place({ x: right, y: top }), place({ x: right, y: bottom }), place({ x: left, y: bottom })];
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
		const positions: Record<NonNullable<LabelStyle["pointerDirection"]>, [x: number, y: number]> = {
			UP: [-width / 2, pointer],
			DOWN: [-width / 2, -height - pointer],
			LEFT: [pointer, -height / 2],
			RIGHT: [-width - pointer, -height / 2]
		};
		const [x, y] = positions[style.pointerDirection ?? "DOWN"];
		context.translate(x, y);
		context.globalAlpha = style.backgroundOpacity;
		context.fillStyle = style.backgroundColor;
		context.beginPath();
		context.roundRect(0, 0, width, height, style.cornerRadius);
		context.fill();
	});
};

/** The name of a token and its distance, below it. Owlbear changes its size with the zoom, so this is not an exact copy. */
export const drawTokenName = (context: CanvasRenderingContext2D, item: Image, dpi: number, distance?: string) => {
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

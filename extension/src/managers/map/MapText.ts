/* Draws the texts of a scene on a canvas */
import type { Image, Label, LabelStyle, TextContent } from "@owlbear-rodeo/sdk";
import { getImageCorners } from "./MapOutlines";

/** The text without its layout */
const getPlainText = ({ type, plainText, richText }: TextContent) => {
	type Node = TextContent["richText"][number];
	const flatten = (node: Node): string => "text" in node ? node.text : node.children.map(flatten).join(node.children.some(child => "children" in child) ? "\n" : "");
	return type === "RICH" ? richText.map(flatten).join("\n") : plainText;
};

/** Split a text into lines which fit, in the font of the canvas */
const wrapText = (context: CanvasRenderingContext2D, text: string, maxWidth: number) => text.split("\n").flatMap((paragraph) => {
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

/** Draw a text. What belongs below it can be drawn once its size is known. */
export const drawText = (context: CanvasRenderingContext2D, content: TextContent, onMeasure?: (width: number, height: number) => void) => {
	const { style, width, height } = content;
	const text = getPlainText(content);
	if (text.trim() === "")
		return;

	context.font = `${style.fontWeight} ${style.fontSize}px "${style.fontFamily}", Roboto, Arial, sans-serif`;
	const lines = wrapText(context, text, width === "AUTO" ? Infinity : width - style.padding * 2);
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

export const drawLabel = (context: CanvasRenderingContext2D, item: Label) => {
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

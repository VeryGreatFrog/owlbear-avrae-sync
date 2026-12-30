/* What everything which is drawn on a token has in common */
import type { BoundingBox, Image, Metadata, TextContent, Vector2 } from "@owlbear-rodeo/sdk";
import { buildText } from "@owlbear-rodeo/sdk";
import { countCells } from "../tokens/Tokens";

export const getCenter = ({ min, max }: BoundingBox) => ({ x: (min.x + max.x) / 2, y: (min.y + max.y) / 2 });

/** White text in the middle of a box */
export const centerText = (plainText: string, box: { width: number; height: number }, style: { fontSize: number; fontWeight?: number; strokeWidth?: number }): TextContent => ({
	plainText,
	type: "PLAIN",
	style: {
		fillColor: "white",
		fillOpacity: 1,
		strokeColor: "black",
		strokeOpacity: 1,
		strokeWidth: 0,
		textAlign: "CENTER",
		textAlignVertical: "MIDDLE",
		fontFamily: "roboto",
		fontWeight: 400,
		lineHeight: 1,
		padding: 0,
		...style
	},
	richText: [],
	...box
});

/** The health bar sits above the grid cells of the token, and is always a whole number of cells wide */
export const getBarBox = (item: Image, boundingBox: BoundingBox, sceneDpi: number) => {
	// Use the size of the image, as the bounding box grows when a token is rotated
	const width = sceneDpi * countCells(item.image.width * item.scale.x, item.grid.dpi);
	const rows = countCells(item.image.height * item.scale.y, item.grid.dpi);

	// Only the width depends on the token, so the bar looks the same on every size
	const height = sceneDpi * 0.09;
	const center = getCenter(boundingBox);
	// Tokens can be smaller than their cells, but the bar should not be inside them
	const top = Math.min(boundingBox.min.y, center.y - sceneDpi * rows / 2);
	return { width, height, position: { x: center.x - width / 2, y: top - height } };
};

/** The part of the builders of Owlbear which is the same for every type of item */
interface ItemBuilder<Builder> {
	name: (name: string) => Builder;
	attachedTo: (id: string) => Builder;
	metadata: (metadata: Metadata) => Builder;
	visible: (isVisible: boolean) => Builder;
	locked: (isLocked: boolean) => Builder;
}

/** Attach something to a token. It is hidden from players when the token is. */
export const attachMarker = <Builder extends ItemBuilder<Builder>>(builder: Builder, token: Image, label: string, metadata: Metadata) => builder
	.name(`${token.text.plainText}: ${label}`)
	.attachedTo(token.id)
	.metadata(metadata)
	.visible(token.visible)
	.locked(true);

/** Text on another marker, which keeps its size when the token is resized */
export const buildMarkerText = (token: Image, markerId: string, position: Vector2, text: TextContent, metadata: Metadata) => buildText()
	.attachedTo(markerId)
	.layer("TEXT")
	.locked(true)
	.visible(token.visible)
	.metadata(metadata)
	.disableAttachmentBehavior(["SCALE"])
	.text(text)
	.position(position);

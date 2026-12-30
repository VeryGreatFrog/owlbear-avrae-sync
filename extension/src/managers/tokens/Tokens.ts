/* What can be read from a token, without looking at the combat */
import type { Image, Item } from "@owlbear-rodeo/sdk";
import { isImage } from "@owlbear-rodeo/sdk";

export const isCharacterToken = (item: Item): item is Image => item.layer === "CHARACTER" && isImage(item);

/** The name a token can be linked by: its label, or its item name when it has no label */
export const getTokenName = (item: Image) => item.text.plainText.trim() || item.name.trim();

/** The name of a token in a message to the user */
export const getDisplayName = (item: Image) => getTokenName(item) || "Unnamed token";

/** How large a token is on the map. Its bounding box is no use for that, as it grows when the token is rotated. */
export const getTokenSize = ({ image, scale, grid }: Image, sceneDpi: number) => ({
	width: Math.abs(image.width * scale.x) / grid.dpi * sceneDpi,
	height: Math.abs(image.height * scale.y) / grid.dpi * sceneDpi
});

/** How many whole grid cells a token takes up next to each other, for a width or height in the pixels of its image */
export const countCells = (size: number, imageDpi: number) => Math.max(1, Math.round(Math.abs(size) / imageDpi));

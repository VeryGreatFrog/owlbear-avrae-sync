import type { BoundingBox, GridColor, GridLineType, GridType, Image, Item, Metadata } from "@owlbear-rodeo/sdk";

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

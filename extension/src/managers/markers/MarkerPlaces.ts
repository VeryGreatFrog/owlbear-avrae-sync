/*
 * Finds markers which are not on their token anymore. Owlbear moves what is attached to a token along with it, but it
 * decides what that is when someone starts to drag. A marker which is added during the drag stays where the token was.
 */
import type { Item, Vector2 } from "@owlbear-rodeo/sdk";
import { isPosition } from "../../helper";
import { addToMarker, getMarker } from "./Markers";

// How far a marker can be off, in the units of the map, before it counts as left behind
const tolerance = 5;

const rotate = ({ x, y }: Vector2, degrees: number): Vector2 => {
	const angle = degrees * Math.PI / 180;
	return { x: x * Math.cos(angle) - y * Math.sin(angle), y: x * Math.sin(angle) + y * Math.cos(angle) };
};

/** Where a marker is as seen from its token, which stays the same when that is moved, rotated or resized */
const getPlace = (marker: Item, { position, rotation, scale }: Item): Vector2 => {
	const { x, y } = rotate({ x: marker.position.x - position.x, y: marker.position.y - position.y }, -rotation);
	return { x: x / scale.x, y: y / scale.y };
};

/** Save in new markers where on the token they belong */
export const rememberPlaces = (markers: Item[], token: Item) => markers.map(marker =>
	marker.attachedTo === token.id ? { ...marker, metadata: addToMarker(marker, { place: getPlace(marker, token) }) } : marker);

const isLeftBehind = (marker: Item, token: Item) => {
	const place = getMarker(marker)?.place;
	// Markers from before this was saved
	if (!isPosition(place))
		return false;
	const now = getPlace(marker, token);
	return Math.hypot((now.x - place.x) * token.scale.x, (now.y - place.y) * token.scale.y) > tolerance;
};

/** The markers which were left behind, by the ID of their token */
export const findLeftBehind = (items: Item[]) => {
	const byId = new Map(items.map(item => [item.id, item]));
	const found = new Map<string, string[]>();
	for (const marker of items) {
		const token = marker.attachedTo === undefined ? undefined : byId.get(marker.attachedTo);
		if (token && isLeftBehind(marker, token))
			found.set(token.id, [...found.get(token.id) ?? [], marker.id]);
	}
	return found;
};

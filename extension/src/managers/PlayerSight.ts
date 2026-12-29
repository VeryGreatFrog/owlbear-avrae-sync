import type { Image } from "@owlbear-rodeo/sdk";
import { getImageCorners } from "./MapCanvas";
import { checkFog, createFogCheck, drawFog, readFog } from "./MapFog";
import { getFrame } from "./MapFrames";
import { isVisible } from "./MapImage";
import { getBox } from "./MapOutlines";
import { readScene } from "./MapReader";

/**
 * Get a function which tells whether players can see a token, so without any part of it in the fog.
 * Throws a MapUnavailableError in scenes where that is not certain, like those with dynamic fog.
 */
export const createSightCheck = async () => {
	const scene = await readScene();
	checkFog(scene);
	const parts = readFog(scene);
	const items = new Map(scene.items.map(item => [item.id, item]));

	return (token: Image) => {
		if (!isVisible(token, items))
			return false;
		const view = getBox(getImageCorners(token, scene.grid.dpi));
		const { width, height, transform, scale } = getFrame(view, scene.grid.dpi);
		return !createFogCheck(drawFog(width, height, transform, scene, parts), view, scale)(view);
	};
};

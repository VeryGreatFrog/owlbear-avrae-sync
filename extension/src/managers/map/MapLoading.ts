import type { Image } from "@owlbear-rodeo/sdk";
import { isMarker } from "../markers/Markers";
import { MapUnavailableError } from "./MapScene";

const loadTimeoutMs = 15_000;

// Images are the same for every picture, so only load the ones which are new
let imageCache = new Map<string, Promise<HTMLImageElement>>();

const loadImage = async (url: string) => {
	const response = await fetch(url, { signal: AbortSignal.timeout(loadTimeoutMs) });
	if (!response.ok)
		throw new Error(`Status ${response.status}`);
	// Drawing the address itself would not allow reading the picture afterwards
	const objectUrl = URL.createObjectURL(await response.blob());
	try {
		return await new Promise<HTMLImageElement>((resolve, reject) => {
			const image = new Image();
			image.onload = () => resolve(image);
			image.onerror = () => reject(new Error("Not an image"));
			image.src = objectUrl;
		});
	}
	finally {
		URL.revokeObjectURL(objectUrl);
	}
};

export const loadImages = async (items: Image[]) => {
	const previous = imageCache;
	imageCache = new Map(items.map(({ image }) => [image.url, previous.get(image.url) ?? loadImage(image.url)]));
	const cache = imageCache;
	const loaded = new Map<string, HTMLImageElement>();
	await Promise.all(items.map(async (item) => {
		const { url } = item.image;
		try {
			loaded.set(url, await cache.get(url)!);
		}
		catch (error) {
			console.error("Could not load an image for the map", url, error);
			cache.delete(url);
			// An image can cover something which players should not see. The markers of this extension never do.
			if (!isMarker(item)) {
				throw new MapUnavailableError(item.image.mime.startsWith("video/")
					? "Animated maps and tokens can't be shown in Discord."
					: `The image of "${item.name}" could not be loaded.`);
			}
		}
	}));
	return loaded;
};

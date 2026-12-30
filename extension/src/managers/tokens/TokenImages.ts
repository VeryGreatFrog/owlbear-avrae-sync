/*
 * The images the GM chose for new tokens. They come from the GM's own Owlbear library, so this only remembers where Owlbear keeps them.
 * The choices stay in the browser of the GM, as players can read what is saved in the room.
 */
import type { ImageDownload } from "@owlbear-rodeo/sdk";
import OBR from "@owlbear-rodeo/sdk";
import { reactive } from "vue";
import { getPluginId, isPlainObject, isPlayerGM, isPosition } from "../../helper";
import { normalizeName } from "./NameLinks";

export type TokenImage = Pick<ImageDownload, "name" | "image" | "grid" | "scale">;

const getStorageKey = () => getPluginId(`tokenImages/${OBR.room.id}`);

const isTokenImage = (value: unknown): value is TokenImage =>
	isPlainObject(value)
	&& isPlainObject(value.image) && typeof value.image.url === "string" && Number.isFinite(value.image.width) && Number.isFinite(value.image.height)
	&& isPlainObject(value.grid) && Number.isFinite(value.grid.dpi) && isPosition(value.grid.offset)
	&& isPosition(value.scale);

const readImages = (): Record<string, TokenImage> => {
	try {
		const saved: unknown = JSON.parse(localStorage.getItem(getStorageKey()) ?? "null");
		return isPlainObject(saved)
			? Object.fromEntries(Object.entries(saved).filter((entry): entry is [string, TokenImage] => isTokenImage(entry[1])))
			: {};
	}
	catch {
		return {};
	}
};

/** What a combatant is, going by its name: Avrae numbers creatures of the same kind, like GO1 and GO2 */
export const getKind = (name: string) => name.replace(/\s*\d+$/, "") || name;

/** What Owlbear says went wrong, which is not always an Error */
const getReason = (error: unknown): string => {
	if (typeof error === "string")
		return error;
	if (error instanceof Error)
		return error.message;
	if (!isPlainObject(error))
		return "";
	return typeof error.message === "string" ? error.message : getReason(error.error);
};

const getKey = (kind: string) => normalizeName(kind);

const noImages: Record<string, TokenImage> = {};

const tokenImages = reactive({
	images: noImages,

	find(kind: string): TokenImage | undefined {
		return this.images[getKey(kind)];
	},

	save(images: Record<string, TokenImage>) {
		this.images = images;
		try {
			localStorage.setItem(getStorageKey(), JSON.stringify(images));
		}
		catch {
			// Some browsers block this inside Owlbear. The choice then works until the room is closed.
		}
	},

	/** Let the GM pick an image from their library for everyone of this kind */
	async choose(kind: string) {
		if (!await isPlayerGM())
			return;
		try {
			// Leave the search out, as Owlbear may refuse an empty one
			const picked = (await OBR.assets.downloadImages(false, undefined, "CHARACTER")).at(0);
			if (picked === undefined)
				return;
			const { name, image, grid, scale } = picked;
			this.save({ ...this.images, [getKey(kind)]: { name, image, grid, scale } });
		}
		catch (error) {
			console.error("Could not choose an image", error);
			await OBR.notification.show(`Could not choose an image. ${getReason(error)}`.trim(), "ERROR");
		}
	},

	/** Go back to the plain token */
	remove(kind: string) {
		this.save(Object.fromEntries(Object.entries(this.images).filter(([key]) => key !== getKey(kind))));
	},

	init() {
		this.images = readImages();
	}
});

export default tokenImages;

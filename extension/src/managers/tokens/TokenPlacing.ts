/* Places a token for combatants which have none. Only a GM can do this. */
import type { Image } from "@owlbear-rodeo/sdk";
import type { TokenImage } from "./TokenImages";
import OBR, { buildImage, isImage } from "@owlbear-rodeo/sdk";
import { computed, reactive, watch } from "vue";
import { getPluginId, isPlayerGM } from "../../helper";
import tokenManager from "../combat/TokenManager";
import { getImageCorners } from "../map/MapCanvas";
import { getBox } from "../map/MapOutlines";
import { isMarker } from "../markers/Markers";
import { noteUse } from "../Uses";
import { findFreeSpots } from "./FreeSpots";
import { missingNames } from "./MissingTokens";
import nameLinks from "./NameLinks";
import tokenImages, { getKind } from "./TokenImages";
import { countCells, isCharacterToken } from "./Tokens";

const getHidingKey = () => getPluginId(`hidesNewCreatures/${OBR.room.id}`);

const readHiding = () => {
	try {
		return localStorage.getItem(getHidingKey()) !== "false";
	}
	catch {
		return true;
	}
};

const placing = reactive({
	isBusy: false,
	/** Whether new creatures are hidden from players, which is on until the GM turns it off */
	hidesCreatures: true,
	/** The tokens which were placed last, by item ID */
	lastIds: [] as string[],

	setHiding(isOn: boolean) {
		this.hidesCreatures = isOn;
		try {
			localStorage.setItem(getHidingKey(), String(isOn));
		}
		catch {
			// Some browsers block this inside Owlbear. The choice then works until the room is closed.
		}
	}
});

export default placing;

/** The tokens which can still be taken back */
export const undoableIds = computed(() => placing.lastIds.filter(id => tokenManager.tokenNames.has(id)));

const getPlainImage = (isPlayer: boolean): TokenImage => ({
	name: "Plain token",
	image: { width: 256, height: 256, mime: "image/svg", url: `${window.location.origin}/tokens/${isPlayer ? "player" : "creature"}.svg` },
	grid: { dpi: 256, offset: { x: 128, y: 128 } },
	scale: { x: 1, y: 1 }
});

/** How many cells the longest side of a new token takes up */
const getCells = ({ image, grid, scale }: TokenImage) =>
	countCells(Math.max(image.width * Math.abs(scale.x), image.height * Math.abs(scale.y)), grid.dpi);

/** The middle of the view of this player, on the map */
const getViewCenter = async () => {
	const [width, height] = await Promise.all([OBR.viewport.getWidth(), OBR.viewport.getHeight()]);
	return OBR.viewport.inverseTransformPoint({ x: width / 2, y: height / 2 });
};

const buildToken = (name: string, { image, grid, scale }: TokenImage, isVisible: boolean, middle: { x: number; y: number }, dpi: number) =>
	buildImage({ ...image }, { dpi: grid.dpi, offset: { ...grid.offset } })
		.layer("CHARACTER")
		.name(name)
		.plainText(name)
		.scale({ ...scale })
		.visible(isVisible)
		// The position of an image is where its offset is, which is not always the middle
		.position({
			x: middle.x + (grid.offset.x - image.width / 2) / grid.dpi * dpi * scale.x,
			y: middle.y + (grid.offset.y - image.height / 2) / grid.dpi * dpi * scale.y
		})
		.build();

const placeTokens = async (kinds: string[]) => {
	await tokenManager.fetchInitiative();
	const { combatants } = tokenManager;
	const [items, dpi, center] = await Promise.all([OBR.scene.items.getItems(), OBR.scene.grid.getDpi(), getViewCenter()]);
	// The known tokens can be a moment behind
	const matched = new Set(items.filter(isCharacterToken).map(item => nameLinks.findCombatantName(item, Object.keys(combatants))));
	const names = [...missingNames.value].filter(name => !matched.has(name) && kinds.includes(getKind(name)));

	const taken = items
		.filter((item): item is Image => isImage(item) && ["CHARACTER", "MOUNT", "PROP"].includes(item.layer) && !isMarker(item))
		.map(item => getBox(getImageCorners(item, dpi)));
	const isPlayer = (name: string) => Boolean(combatants[name]?.isPlayer);
	const images = names.map(name => tokenImages.find(getKind(name)) ?? getPlainImage(isPlayer(name)));
	const spots = await findFreeSpots(center, images.map(getCells), taken, dpi);
	const tokens = names.flatMap((name, index) => {
		const [spot, image] = [spots[index], images[index]];
		// With a link, a token only matches by the name in that link
		const label = nameLinks.links[name] ?? name;
		// Where a creature is can give away an ambush, so the GM decides when players see it
		const isVisible = isPlayer(name) || !placing.hidesCreatures;
		return spot && image ? [buildToken(label, image, isVisible, spot, dpi)] : [];
	});
	if (tokens.length === 0) {
		await OBR.notification.show(names.length === 0 ? "Everyone already has a token." : "There is no free space near your view.", "INFO");
		return;
	}
	await OBR.scene.items.addItems(tokens);
	placing.lastIds = tokens.map(({ id }) => id);
	noteUse("placeTokens");
	const hidden = tokens.filter(({ visible }) => !visible).length;
	const left = names.length - tokens.length;
	await OBR.notification.show([
		`Placed ${tokens.length} ${tokens.length === 1 ? "token" : "tokens"}.`,
		hidden > 0 ? `${hidden} hidden from players until you show ${hidden === 1 ? "it" : "them"}.` : "",
		left > 0 ? `No free space for ${left} more.` : ""
	].filter(part => part !== "").join(" "), "SUCCESS");
};

const removePlacedTokens = async () => {
	const items = await OBR.scene.items.getItems();
	const ids = new Set(placing.lastIds);
	const markers = items.filter(isMarker);
	// The text of a health bar is attached to the bar, and not to the token itself
	for (let level = 0; level < 2; level++)
		markers.filter(({ attachedTo }) => ids.has(attachedTo ?? "")).forEach(({ id }) => ids.add(id));
	const toDelete = items.filter(({ id }) => ids.has(id)).map(({ id }) => id);
	if (toDelete.length > 0)
		await OBR.scene.items.deleteItems(toDelete);
	placing.lastIds = [];
};

/** Run one of these at a time, and not while the tokens are being drawn */
const run = async (action: () => Promise<void>, errorMessage: string) => {
	if (placing.isBusy)
		return;
	placing.isBusy = true;
	tokenManager.queueUpdate(async () => {
		try {
			if (await isPlayerGM() && await OBR.scene.isReady())
				await action();
		}
		catch (error) {
			console.error(errorMessage, error);
			await OBR.notification.show(errorMessage, "ERROR");
		}
		finally {
			placing.isBusy = false;
		}
	});
};

/** Place a token for everyone of these kinds who has none, near the middle of the GM's view */
export const placeMissingTokens = async (kinds: string[]) => run(async () => placeTokens(kinds), "Could not place the tokens.");

/** Remove the tokens which were placed last */
export const undoPlacing = async () => run(removePlacedTokens, "Could not remove the tokens.");

export const initTokenPlacing = () => {
	tokenImages.init();
	placing.hidesCreatures = readHiding();
	// Once the fight goes on, the tokens are in use and should not disappear with one click
	const getTurn = () => {
		const { currentCombatants, round } = tokenManager;
		return JSON.stringify([round, ...currentCombatants.map(({ name, group }) => group ?? name)]);
	};
	watch(getTurn, () => placing.lastIds = []);
};

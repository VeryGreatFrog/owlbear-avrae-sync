import type { Image, Item } from "@owlbear-rodeo/sdk";
import type { CombatantData, Shortened } from "../types";
import type { Changes } from "./TokenMarkers";
import OBR, { isImage } from "@owlbear-rodeo/sdk";
import { reactive, watch } from "vue";
import { isPlayerGM } from "../helper";
import room from "./ChannelConnection";
import { getDeadCombatant, getMarker, isMarker } from "./Markers";
import nameLinks, { getTokenName, normalizeName } from "./NameLinks";
import { buildDeadMarker, isDead } from "./TokenCreators";
import { hasChanged, updateMarkers } from "./TokenMarkers";

export const isCharacterToken = (item: Item): item is Image => item.layer === "CHARACTER" && isImage(item);

// How long to wait after a change, so that typing a name or dragging a corner does not cause an update per step
const redrawDelayMs = 1000;

// Tokens which were renamed, resized or (un)linked, and still have to be redrawn
const changedTokenIds = new Set<string>();
let changedTokensTimer: ReturnType<typeof setTimeout> | undefined;

// The size of every character token as last seen, by item ID
let knownSizes = new Map<string, string>();

// Everything which determines how large a token is on the map
const getSizeKey = ({ scale, image, grid }: Image) => [scale.x, scale.y, image.width, image.height, grid.dpi].join();

// Tokens which missed an update because someone had them selected
const skippedTokenIds = new Set<string>();

// The combatants which died while their token was selected, by item ID. Avrae often removes them before the token is deselected.
const missedDeaths = new Map<string, string>();

/** The tokens which are selected by anyone in the room */
const getSelectedIds = async () => {
	const [selection, players] = await Promise.all([OBR.player.getSelection(), OBR.party.getPlayers()]);
	return new Set([...selection ?? [], ...players.flatMap(player => player.selection ?? [])]);
};

/** What to change on a token which belongs to nobody in the combat */
const clearToken = async (item: Image, markers: Item[], combatantNames: string[], isSelected: boolean, sceneDpi: number): Promise<Changes> => {
	const unchanged = { toAdd: [], toDelete: [] };
	// Without any combatants the last state is kept until it is cleared
	if (combatantNames.length === 0)
		return unchanged;

	// The combatant left the combat, so remove what is still on its token. Only the X of a dead one stays,
	// unless that combatant is still in the combat, because then this token was renamed or unlinked.
	const isGone = (name?: string) => name !== undefined && !combatantNames.includes(name);
	const leftovers = markers.filter(marker => !isGone(getDeadCombatant(marker)));
	const missedDeath = missedDeaths.get(item.id);
	const isMarkerMissing = isGone(missedDeath) && leftovers.length === markers.length;
	if (isSelected) {
		if (leftovers.length > 0 || isMarkerMissing)
			skippedTokenIds.add(item.id);
		return unchanged;
	}
	missedDeaths.delete(item.id);
	return {
		toAdd: missedDeath !== undefined && isMarkerMissing
			? [buildDeadMarker(item, await OBR.scene.items.getItemBounds([item.id]), missedDeath, sceneDpi)]
			: [],
		toDelete: leftovers.map(({ id }) => id)
	};
};

// Updates run one at a time, as overlapping ones would both add the same markers
let updateQueue: Promise<void> = Promise.resolve();

interface State {
	/** The combatants as they were last drawn */
	combatantCache: Record<string, CombatantData>;
	/** The combatants in the last fetched initiative */
	combatants: Record<string, CombatantData>;
	/** Whether there is a combat in the channel. Only "ended" is certain: "none" can also mean that Avrae's message was unpinned. */
	combatStatus: "none" | "active" | "ended";
	/** The round of that initiative, which is zero until the first turn */
	round: number;
	/** What Avrae left out of that initiative */
	shortened: Shortened;
	/** The name of every character token in the scene, by item ID */
	tokenNames: Map<string, string>;
	/** The label of every character token, which combatants are automatically matched to, by item ID */
	tokenLabels: Map<string, string>;
	/** Whether the tokens of an open scene are known */
	isSceneLoaded: boolean;
}

const nothingShortened: Shortened = { notesHidden: false, nearlyFull: false, groups: [] };

const initialState: State = {
	combatantCache: {},
	combatants: {},
	combatStatus: "none",
	round: 0,
	shortened: nothingShortened,
	tokenNames: new Map(),
	tokenLabels: new Map(),
	isSceneLoaded: false
};

const tokenManager = reactive({
	...initialState,

	get isShortened(): boolean {
		return this.shortened.notesHidden || this.shortened.nearlyFull || this.shortened.groups.length > 0;
	},

	async fetchInitiative() {
		const channelId = room.channelId;
		let combatants: Record<string, CombatantData> = {};
		let shortened = nothingShortened;
		let round = 0;
		let status: State["combatStatus"] = "none";
		if (channelId !== "") {
			const response = await fetch(`/api/getInit/${channelId}`);
			// An outage says nothing about the combat, so keep everything as it is
			if (!response.ok)
				throw new Error(`The server responded with status ${response.status}`);
			const data = await response.json();
			if (data.ended === true) {
				status = "ended";
			}
			// Without an active initiative the API returns { error: "message" }
			else if (typeof data.error !== "string") {
				status = "active";
				({ combatants, shortened, round = 0 } = data);
			}
		}
		if (channelId === room.channelId) {
			this.combatants = combatants;
			this.shortened = shortened;
			this.round = round;
			this.combatStatus = status;
		}
		return { combatants, status };
	},

	async fetchCombatants() {
		return (await this.fetchInitiative()).combatants;
	},

	/** Draw the initiative on the tokens. With `onlyIds`, just those tokens are redrawn from scratch. */
	async updateCombatants(onlyIds?: Set<string>) {
		const { combatants, status } = await this.fetchInitiative();
		// A scene which is opened later is drawn at that moment
		if (!await OBR.scene.isReady())
			return;
		if (status === "ended") {
			await this.addMissedDeaths();
			await this.removeMarkers(true);
			this.combatantCache = {};
			skippedTokenIds.clear();
			return;
		}
		if (status === "none")
			return;
		const combatantNames = Object.keys(combatants);
		// Keep the last state on renamed tokens when there is no combat, like on all other tokens
		if (onlyIds && combatantNames.length === 0)
			return;

		const sceneDpi = await OBR.scene.grid.getDpi();
		const markers = await OBR.scene.items.getItems(isMarker);
		const items = (await OBR.scene.items.getItems(isCharacterToken)).filter(item => !onlyIds || onlyIds.has(item.id));

		const toAdd: Item[] = [];
		const toDelete: string[] = [];
		const apply = (changes: Changes) => {
			toAdd.push(...changes.toAdd);
			toDelete.push(...changes.toDelete);
		};
		// Redrawn tokens may show another combatant, so nothing on them can be reused
		const cache: Partial<State["combatantCache"]> = onlyIds ? {} : this.combatantCache;
		// The tokens whose turn it is
		const currentIds = new Set<string>();

		// A token is still selected while it is being renamed, so only skip selected tokens in regular updates
		const selectedIds = onlyIds ? new Set<string>() : await getSelectedIds();
		for (const item of items) {
			const ownMarkers = markers.filter(({ attachedTo }) => attachedTo === item.id);
			const combatantName = nameLinks.findCombatantName(item, combatantNames);
			if (combatantName === undefined) {
				apply(await clearToken(item, ownMarkers, combatantNames, selectedIds.has(item.id), sceneDpi));
				continue;
			}

			const combatant = combatants[combatantName];
			if (combatant.isCurrentTurn === true)
				currentIds.add(item.id);
			const cached = cache[combatantName];
			if (selectedIds.has(item.id)) {
				if (hasChanged(combatant, cached))
					skippedTokenIds.add(item.id);
				if (isDead(combatant.hpStatus))
					missedDeaths.set(item.id, combatantName);
				else
					missedDeaths.delete(item.id);
				continue;
			}
			missedDeaths.delete(item.id);
			if (onlyIds)
				skippedTokenIds.delete(item.id);
			apply(await updateMarkers(item, combatant, cached, ownMarkers, sceneDpi));
		}

		if (!onlyIds) {
			const isOldTurn = (marker: Item) => Boolean(getMarker(marker)?.isCurrentTurn) && !currentIds.has(marker.attachedTo ?? "");
			toDelete.push(...markers.filter(isOldTurn).map(({ id }) => id));
		}
		if (toAdd.length > 0)
			await OBR.scene.items.addItems(toAdd);
		if (toDelete.length > 0)
			await OBR.scene.items.deleteItems([...new Set(toDelete)]);

		if (!onlyIds) {
			this.combatantCache = combatants;
			// A token may have been deselected during this update
			await this.redrawDeselected();
		}
	},
	/** Redraw the tokens which missed an update while they were selected, and no longer are */
	async redrawDeselected() {
		if (skippedTokenIds.size === 0)
			return;

		const selectedIds = await getSelectedIds();
		const deselected = [...skippedTokenIds].filter(id => !selectedIds.has(id));
		deselected.forEach(id => skippedTokenIds.delete(id));
		this.redrawTokens(deselected);
	},
	/** Run something after the updates which are under way */
	queueUpdate(update: () => Promise<void>) {
		updateQueue = updateQueue.then(update).catch(error => console.error("Could not update the tokens", error));
	},
	/** Draw everything again, also for players and when nothing changed */
	forceUpdate() {
		room.lastUpdateMs = Date.now();
		this.queueUpdate(async () => {
			this.combatantCache = {};
			await this.updateCombatants();
		});
	},
	/** Bring the tokens up to date. With `redraw`, also draw what did not change since the last update. */
	syncTokens(redraw = false) {
		this.queueUpdate(async () => {
			// Only let the GM draw the update, or markers are added twice
			if (!await isPlayerGM()) {
				await this.fetchInitiative();
				return;
			}
			if (redraw)
				this.combatantCache = {};
			await this.updateCombatants();
		});
	},
	/** Redraw specific tokens, because the combatant they belong to may have changed */
	redrawTokens(ids: string[]) {
		if (ids.length === 0)
			return;

		ids.forEach(id => changedTokenIds.add(id));
		clearTimeout(changedTokensTimer);
		changedTokensTimer = setTimeout(() => {
			const changedIds = new Set(changedTokenIds);
			changedTokenIds.clear();
			this.queueUpdate(async () => {
				// Only let the GM draw the change, or markers are added twice
				if (await isPlayerGM())
					await this.updateCombatants(changedIds);
			});
		}, redrawDelayMs);
	},
	/** Remember the names and sizes of all tokens, and redraw the ones which were added, renamed or resized */
	trackTokens(items: Item[]) {
		const tokens = items.filter(isCharacterToken);
		// Compare the label too: a token without one goes by its item name, but is not matched automatically
		const names = new Map(tokens.map(item => [item.id, getTokenName(item)]));
		const labels = new Map(tokens.map(item => [item.id, item.text.plainText]));
		const sizes = new Map(tokens.map(item => [item.id, getSizeKey(item)]));
		// A scene which just opened is drawn as a whole, so its tokens do not count as added
		const changed = tokens.filter(({ id }) =>
			this.tokenLabels.has(id)
				? this.tokenLabels.get(id) !== labels.get(id)
				|| this.tokenNames.get(id) !== names.get(id)
				|| knownSizes.get(id) !== sizes.get(id)
				: this.isSceneLoaded);

		knownSizes = sizes;
		this.tokenNames = names;
		this.tokenLabels = labels;
		this.redrawTokens(changed.map(item => item.id));
	},
	async init() {
		await nameLinks.init();

		OBR.scene.items.onChange(items => this.trackTokens(items));
		const loadScene = async (isReady: boolean) => {
			this.isSceneLoaded = false;
			this.trackTokens(isReady ? await OBR.scene.items.getItems() : []);
			this.isSceneLoaded = isReady;
		};
		OBR.scene.onReadyChange((isReady) => {
			void loadScene(isReady);
			if (isReady)
				this.syncTokens(true);
		});
		await loadScene(await OBR.scene.isReady());

		OBR.player.onChange(() => void this.redrawDeselected());
		OBR.party.onChange(() => void this.redrawDeselected());

		// Redraw the tokens involved in a link which was added, changed or removed
		watch(() => nameLinks.links, (links, oldLinks) => {
			const changed = Object.keys({ ...links, ...oldLinks }).filter(name => links[name] !== oldLinks[name]);
			const names = new Set(changed.flatMap(name => [name, links[name] ?? name, oldLinks[name] ?? name]).map(normalizeName));
			this.redrawTokens([...this.tokenNames].filter(([, name]) => names.has(normalizeName(name))).map(([id]) => id));
		});

		// The extension window is often closed, so also tell the GM when Avrae starts to leave more out
		const getShortenedParts = () => [
			...this.shortened.notesHidden ? ["notes"] : [],
			...this.shortened.nearlyFull ? ["full"] : [],
			...this.shortened.groups.map(({ name }) => `group ${name}`)
		];
		watch(getShortenedParts, async (parts, oldParts) => {
			if (parts.every(part => oldParts.includes(part)) || !await isPlayerGM())
				return;
			await OBR.notification.show("Avrae shortened the initiative, so some tokens show their last known state. Open the extension for details.", "WARNING");
		});

		// Pick up a combat which is already going on, or ended in the meantime, without waiting for the next update from Discord
		watch(() => room.channelId, () => this.syncTokens(true));
		this.syncTokens(true);
	},
	/** Put an X on the tokens whose combatant died while they were selected, when the combat ended before it could be drawn */
	async addMissedDeaths() {
		if (missedDeaths.size === 0)
			return;

		const markers = await OBR.scene.items.getItems(item => getDeadCombatant(item) !== undefined);
		const items = (await OBR.scene.items.getItems(isCharacterToken))
			.filter(({ id }) => missedDeaths.has(id) && !markers.some(marker => marker.attachedTo === id));
		const sceneDpi = await OBR.scene.grid.getDpi();
		const toAdd = await Promise.all(items.map(async item =>
			buildDeadMarker(item, await OBR.scene.items.getItemBounds([item.id]), missedDeaths.get(item.id) ?? "", sceneDpi)));
		missedDeaths.clear();
		if (toAdd.length > 0)
			await OBR.scene.items.addItems(toAdd);
	},
	/** Remove what was drawn on the tokens in this scene. With `keepDead`, the X on dead creatures stays. */
	async removeMarkers(keepDead = false) {
		const markers = await OBR.scene.items.getItems(item => isMarker(item) && !(keepDead && getDeadCombatant(item) !== undefined));
		if (markers.length > 0)
			await OBR.scene.items.deleteItems(markers.map(({ id }) => id));
	},
	/** Remove everything from the tokens. With `stop`, also disconnect the channel, so that nothing is drawn again. */
	async clear(stop = false) {
		missedDeaths.clear();
		await this.removeMarkers();
		if (stop)
			await room.setChannel("");
	},
	/** The initiative changed in Discord */
	receiveUpdate() {
		room.lastUpdateMs = Date.now();
		this.syncTokens();
	}
});

export default tokenManager;

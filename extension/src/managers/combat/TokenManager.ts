import type { Image, Item } from "@owlbear-rodeo/sdk";
import type { CombatantData, Shortened } from "../../types";
import type { Changes } from "../markers/TokenMarkers";
import type { FollowedCombat } from "./FollowedCombat";
import type { Combat } from "./InitiativeRequest";
import OBR from "@owlbear-rodeo/sdk";
import { reactive, watch } from "vue";
import { createQueue, getPluginId, isPlayerGM } from "../../helper";
import room from "../ChannelConnection";
import { isDead } from "../markers/HealthMarkers";
import { findLeftBehind } from "../markers/MarkerPlaces";
import { getDeadCombatant, getMarker, isMarker } from "../markers/Markers";
import { clearMarkers, hasChanged, updateMarkers } from "../markers/TokenMarkers";
import nameLinks, { normalizeName } from "../tokens/NameLinks";
import { getTokenName, isCharacterToken } from "../tokens/Tokens";
import drawer, { initDrawer, pauseDrawing } from "./Drawer";
import { readFollowedCombat } from "./FollowedCombat";
import { createNoCombat, nothingShortened, requestCombat } from "./InitiativeRequest";
import { drawMissedDeaths, findMissedDeaths, missedDeaths } from "./MissedDeaths";

// Asks whoever draws on the tokens to draw everything again
const resyncChannel = getPluginId("resync");

// How long to wait after a change, so that typing a name or dragging a corner does not cause an update per step
const redrawDelayMs = 1000;
// How long to wait before trying again when the initiative could not be loaded, which doubles every time
const firstRetryMs = 5000;
const maxRetryMs = 60_000;
let retryMs = firstRetryMs;
let retryTimer: ReturnType<typeof setTimeout> | undefined;

// Tokens which were renamed, resized or (un)linked, and still have to be redrawn
const changedTokenIds = new Set<string>();
let changedTokensTimer: ReturnType<typeof setTimeout> | undefined;

// The size of every character token as last seen, by item ID
let knownSizes = new Map<string, string>();

// Everything which determines how large a token is on the map
const getSizeKey = ({ scale, image, grid }: Image) => [scale.x, scale.y, image.width, image.height, grid.dpi].join();

// Markers which were left behind by their token, and are already being drawn again
let knownLeftBehind = new Set<string>();

// Tokens which missed an update because someone had them selected
const skippedTokenIds = new Set<string>();

/** The tokens which are selected by anyone in the room */
const getSelectedIds = async () => {
	const [selection, players] = await Promise.all([OBR.player.getSelection(), OBR.party.getPlayers()]);
	return new Set([...selection ?? [], ...players.flatMap(player => player.selection ?? [])]);
};

const noChanges: Changes = { toAdd: [], toDelete: [] };

/** What the tokens are drawn from */
interface Drawing {
	combatants: Record<string, CombatantData>;
	/** The combatants as they are on the tokens now. Who is not in it is drawn from scratch. */
	drawn: Partial<Record<string, CombatantData>>;
	/** The tokens to leave alone, as someone is using them */
	selectedIds: Set<string>;
	sceneDpi: number;
}

/** Find out what to change on a token. When it is selected that is nothing, but it is remembered if it has to be drawn later. */
const getChanges = async (item: Image, markers: Item[], { combatants, drawn, selectedIds, sceneDpi }: Drawing): Promise<Changes> => {
	const names = Object.keys(combatants);
	// Without any combatants the last state is kept until it is cleared
	if (names.length === 0)
		return noChanges;

	const isSelected = selectedIds.has(item.id);
	const name = nameLinks.findCombatantName(item, names);
	const combatant = name === undefined ? undefined : combatants[name];
	if (name === undefined || !combatant) {
		const changes = await clearMarkers(item, markers, names, missedDeaths.get(item.id), sceneDpi);
		if (isSelected) {
			if (changes.toAdd.length > 0 || changes.toDelete.length > 0)
				skippedTokenIds.add(item.id);
			return noChanges;
		}
		missedDeaths.delete(item.id);
		return changes;
	}

	if (isSelected) {
		if (hasChanged(combatant, drawn[name]))
			skippedTokenIds.add(item.id);
		if (isDead(combatant.hpStatus))
			missedDeaths.set(item.id, name);
		else
			missedDeaths.delete(item.id);
		return noChanges;
	}
	missedDeaths.delete(item.id);
	return updateMarkers(item, combatant, drawn[name], markers, sceneDpi);
};

// Updates run one at a time, as overlapping ones would both add the same markers
const queue = createQueue();

interface State {
	/** The combatants as they were last drawn */
	combatantCache: Record<string, CombatantData>;
	/** The combatants in the last fetched initiative */
	combatants: Record<string, CombatantData>;
	/** Whether there was a combat in the channel then */
	combatStatus: Combat["status"];
	/** Why the tokens may be out of date: the initiative could not be loaded, or Owlbear did not accept a change */
	problem: "" | "load" | "draw";
	/** Which combat that is, or was */
	combatId: string;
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

const initialState: State = {
	combatantCache: {},
	combatants: {},
	combatStatus: "none",
	problem: "",
	combatId: "",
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

	/** Whose turn it is, which can be a whole group */
	get currentCombatants(): CombatantData[] {
		return Object.values(this.combatants).filter(({ isCurrentTurn }) => isCurrentTurn);
	},

	/** Ask the server for the combat. When that fails, try again later. */
	async loadCombat(channelId: string) {
		clearTimeout(retryTimer);
		try {
			const combat = await requestCombat(channelId);
			retryMs = firstRetryMs;
			if (this.problem === "load")
				this.problem = "";
			return combat;
		}
		catch (error) {
			this.problem = "load";
			// The update which needed this is lost, so the next one has to draw everything
			this.combatantCache = {};
			retryTimer = setTimeout(() => this.syncTokens(), retryMs);
			retryMs = Math.min(retryMs * 2, maxRetryMs);
			throw error;
		}
	},

	/** Get the combat as it is now, and show it in the extension */
	async fetchInitiative(): Promise<Combat> {
		const { channelId } = room;
		const combat = channelId === "" ? createNoCombat() : await this.loadCombat(channelId);
		// Another channel can be chosen while waiting
		if (channelId === room.channelId) {
			this.combatants = combat.combatants;
			this.shortened = combat.shortened;
			this.round = combat.round;
			this.combatStatus = combat.status;
			this.combatId = combat.combatId;
		}
		return combat;
	},

	async fetchCombatants() {
		return (await this.fetchInitiative()).combatants;
	},

	/** Only for whoever draws on the tokens. Draw the initiative on them. With `onlyIds`, just those tokens are redrawn from scratch. */
	async updateCombatants(onlyIds?: Set<string>) {
		const { combatants, status, combatId, dead } = await this.fetchInitiative();
		// A scene which is opened later is drawn at that moment
		if (status === "none" || !await OBR.scene.isReady())
			return;
		// Someone else can take over while waiting for the initiative
		if (!drawer.isActive)
			return;
		const followed = !onlyIds ? await readFollowedCombat(combatId, dead) : undefined;
		if (status === "ended") {
			await this.finishCombat(followed);
			return;
		}

		if (followed)
			await this.resumeCombat(followed, combatants);
		if (!await this.drawTokens(combatants, onlyIds))
			return;
		await followed?.save([...missedDeaths.values()]);
		if (!onlyIds) {
			this.combatantCache = combatants;
			// A token may have been deselected during this update
			await this.redrawDeselected();
		}
	},
	/** Clear the tokens after a combat, except for the skull on who died */
	async finishCombat(followed?: FollowedCombat) {
		// In a scene where the combat was not followed, a token can just have the same name
		if (followed && !followed.isNew) {
			await findMissedDeaths(followed.newDead, []);
			await drawMissedDeaths();
			await followed.save([]);
		}
		await this.removeMarkers(true);
		this.combatantCache = {};
		skippedTokenIds.clear();
	},
	/** Catch up with what happened in this scene while nobody had the room open */
	async resumeCombat({ isNew, newDead }: FollowedCombat, combatants: Record<string, CombatantData>) {
		if (isNew) {
			// The combat before this one ended in the meantime, so nothing it left behind counts anymore
			missedDeaths.clear();
			await this.removeMarkers(true);
			this.combatantCache = {};
		}
		await findMissedDeaths(newDead.filter(name => !(name in combatants)), Object.keys(combatants));
	},
	/** Change what is different on the tokens in this scene. Returns false when someone else took over before that. */
	async drawTokens(combatants: Record<string, CombatantData>, onlyIds?: Set<string>) {
		const sceneDpi = await OBR.scene.grid.getDpi();
		const markers = await OBR.scene.items.getItems(isMarker);
		const items = (await OBR.scene.items.getItems(isCharacterToken)).filter(item => !onlyIds || onlyIds.has(item.id));
		const drawing: Drawing = {
			combatants,
			// Redrawn tokens may show another combatant, so nothing on them can be reused
			drawn: onlyIds ? {} : this.combatantCache,
			// A token is still selected while it is being renamed, so only skip selected tokens in regular updates
			selectedIds: onlyIds ? new Set() : await getSelectedIds(),
			sceneDpi
		};

		const toAdd: Item[] = [];
		const toDelete = new Set<string>();
		for (const item of items) {
			const changes = await getChanges(item, markers.filter(({ attachedTo }) => attachedTo === item.id), drawing);
			toAdd.push(...changes.toAdd);
			changes.toDelete.forEach(id => toDelete.add(id));
			if (onlyIds)
				skippedTokenIds.delete(item.id);
		}

		if (!onlyIds) {
			// Also on selected tokens, as only one combatant or group can have the turn
			const names = Object.keys(combatants);
			const hasTurn = (item: Image) => combatants[nameLinks.findCombatantName(item, names) ?? ""]?.isCurrentTurn === true;
			const currentIds = new Set(items.filter(hasTurn).map(({ id }) => id));
			markers.filter(marker => Boolean(getMarker(marker)?.isCurrentTurn) && !currentIds.has(marker.attachedTo ?? ""))
				.forEach(({ id }) => toDelete.add(id));
		}
		// Whoever took over does not know about these markers, so they would be on the tokens twice
		if (!drawer.isActive)
			return false;
		if (toAdd.length > 0)
			await OBR.scene.items.addItems(toAdd);
		try {
			if (toDelete.size > 0)
				await OBR.scene.items.deleteItems([...toDelete]);
		}
		catch (error) {
			// Do not leave the new markers on top of the old ones
			await OBR.scene.items.deleteItems(toAdd.map(({ id }) => id)).catch(() => {});
			throw error;
		}
		return true;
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
		queue(update).catch((error) => {
			console.error("Could not update the tokens", error);
			if (this.problem !== "")
				return;
			this.problem = "draw";
			// A player can't do anything about it, so leave the tokens to the GM
			void isPlayerGM().then(async (isGM) => {
				if (isGM || !drawer.isActive)
					return;
				await pauseDrawing();
				this.problem = "";
			});
		});
	},
	/** Draw everything again, also when nothing changed. Anyone can ask for it, but the one who draws on the tokens does it. */
	forceUpdate() {
		room.lastUpdateMs = Date.now();
		this.syncTokens(true);
		if (!drawer.isActive) {
			OBR.broadcast.sendMessage(resyncChannel, {}, { destination: "REMOTE" })
				.catch(error => console.error("Could not ask for a resync", error));
		}
	},
	/** Bring the tokens up to date. With `redraw`, also draw what did not change since the last update. */
	syncTokens(redraw = false) {
		this.queueUpdate(async () => {
			if (!drawer.isActive) {
				await this.fetchInitiative();
				this.problem = "";
				return;
			}
			if (redraw)
				this.combatantCache = {};
			await this.updateCombatants();
			this.problem = "";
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
				if (drawer.isActive)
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
		this.redrawLeftBehind(items);
	},
	/** Redraw the tokens which were moved without everything that is drawn on them. Once per marker, in case that does not help. */
	redrawLeftBehind(items: Item[]) {
		if (!drawer.isActive)
			return;
		const leftBehind = [...findLeftBehind(items)];
		this.redrawTokens(leftBehind.filter(([, markerIds]) => markerIds.some(id => !knownLeftBehind.has(id))).map(([id]) => id));
		knownLeftBehind = new Set(leftBehind.flatMap(([, markerIds]) => markerIds));
	},
	async init() {
		await nameLinks.init();
		await initDrawer();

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

		OBR.broadcast.onMessage(resyncChannel, () => this.syncTokens(true));
		// Someone else may have left the tokens as they were a while ago
		watch(() => drawer.isActive, isActive => isActive && this.syncTokens(true));
		// Health is on tokens which did not change either
		watch(() => room.monsterHealth, () => this.syncTokens(true));
		// Pick up a combat which is already going on, or ended in the meantime, without waiting for the next update from Discord
		watch(() => room.channelId, () => this.syncTokens(true));
		this.syncTokens(true);
	},
	/** Remove what was drawn on the tokens in this scene. With `keepDead`, the skull on dead creatures stays. */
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

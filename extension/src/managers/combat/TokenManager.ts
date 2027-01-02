/* Keeps the tokens up to date with the combat in Discord: when to load it, and when to draw it */
import type { Item } from "@owlbear-rodeo/sdk";
import type { CombatantData, Shortened } from "../../types";
import type { FollowedCombat } from "./FollowedCombat";
import type { Combat } from "./InitiativeRequest";
import OBR from "@owlbear-rodeo/sdk";
import { reactive, watch } from "vue";
import { createQueue, getPluginId, isPlayerGM } from "../../helper";
import room from "../room/RoomSettings";
import nameLinks, { normalizeName } from "../tokens/NameLinks";
import drawer, { initDrawer, pauseDrawing } from "./Drawer";
import { readFollowedCombat } from "./FollowedCombat";
import { createNoCombat, nothingShortened, requestCombat } from "./InitiativeRequest";
import { drawMissedDeaths, findMissedDeaths, missedDeaths } from "./MissedDeaths";
import { compareTokens, findNewLeftBehind, readTokens } from "./TokenChanges";
import { drawTokens, forgetSkipped, removeMarkers, takeDeselected } from "./TokenDrawing";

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

// The tokens in the open scene, as last seen
let knownTokens = readTokens([]);

/** What Avrae leaves out of the initiative, as a list to notice when it gets longer */
const describeShortened = ({ notesHidden, nearlyFull, groups }: Shortened) => [
	...notesHidden ? ["notes"] : [],
	...nearlyFull ? ["full"] : [],
	...groups.map(({ name }) => `group ${name}`)
];

/** Tell the GM when Avrae starts to leave more out, as the extension window is often closed */
const warnShortened = async (parts: string[], oldParts: string[]) => {
	if (parts.every(part => oldParts.includes(part)) || !await isPlayerGM())
		return;
	await OBR.notification.show("Avrae shortened the initiative, so some tokens show their last known state. Open the extension for details.", "WARNING");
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
		if (!await drawTokens(combatants, this.combatantCache, onlyIds))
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
		await removeMarkers(true);
		this.combatantCache = {};
		forgetSkipped();
	},
	/** Catch up with what happened in this scene while nobody had the room open */
	async resumeCombat({ isNew, newDead }: FollowedCombat, combatants: Record<string, CombatantData>) {
		if (isNew) {
			// The combat before this one ended in the meantime, so nothing it left behind counts anymore
			missedDeaths.clear();
			await removeMarkers(true);
			this.combatantCache = {};
		}
		await findMissedDeaths(newDead.filter(name => !(name in combatants)), Object.keys(combatants));
	},
	/** Redraw the tokens which missed an update while they were selected, and no longer are */
	async redrawDeselected() {
		this.redrawTokens(await takeDeselected());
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
		const tokens = readTokens(items);
		const { added, changed } = compareTokens(knownTokens, tokens);
		knownTokens = tokens;
		this.tokenNames = tokens.names;
		this.tokenLabels = tokens.labels;
		this.redrawTokens(changed);
		// A scene which just opened is drawn as a whole, so its tokens do not count as added
		if (this.isSceneLoaded)
			this.redrawTokens(added);
		if (drawer.isActive)
			this.redrawTokens(findNewLeftBehind(items));
	},
	/** Redraw the tokens involved in a link which was added, changed or removed */
	redrawLinked(links: Record<string, string>, oldLinks: Record<string, string>) {
		const changed = Object.keys({ ...links, ...oldLinks }).filter(name => links[name] !== oldLinks[name]);
		const names = new Set(changed.flatMap(name => [name, links[name] ?? name, oldLinks[name] ?? name]).map(normalizeName));
		this.redrawTokens([...this.tokenNames].filter(([, name]) => names.has(normalizeName(name))).map(([id]) => id));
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

		watch(() => nameLinks.links, (links, oldLinks) => this.redrawLinked(links, oldLinks));
		watch(() => describeShortened(this.shortened), warnShortened);

		OBR.broadcast.onMessage(resyncChannel, () => this.syncTokens(true));
		// Someone else may have left the tokens as they were a while ago
		watch(() => drawer.isActive, isActive => isActive && this.syncTokens(true));
		// Health and effects are on tokens which did not change either
		watch(() => [room.monsterHealth, room.effectDisplay, room.hidesDurations], () => this.syncTokens(true));
		// Pick up a combat which is already going on, or ended in the meantime, without waiting for the next update from Discord
		watch(() => room.channelId, () => this.syncTokens(true));
		this.syncTokens(true);
	},
	/** Remove everything from the tokens. With `stop`, also disconnect the channel, so that nothing is drawn again. */
	async clear(stop = false) {
		missedDeaths.clear();
		await removeMarkers();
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

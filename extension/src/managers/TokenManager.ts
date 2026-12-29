import type { BoundingBox, Image, Item, Shape } from "@owlbear-rodeo/sdk";
import type { CombatantData, Shortened } from "../socket";
import OBR, { isImage } from "@owlbear-rodeo/sdk";

import { reactive, watch } from "vue";
import { getPluginId, isPlainObject } from "../helper";
import room from "./ChannelConnection";
import nameLinks, { getTokenName, normalizeName } from "./NameLinks";
import { buildConditionTokens, buildCurrentTurnToken, buildHealthStatusToken, buildHealthToken } from "./TokenCreators";

const isCharacterToken = (item: Item): item is Image => item.layer === "CHARACTER" && isImage(item);

// How long to wait after a change, so that typing a name or dragging a corner does not cause an update per step
const redrawDelayMs = 1000;

// Tokens which were renamed, resized or (un)linked, and still have to be redrawn
const changedTokenIds = new Set<string>();
let changedTokensTimer: ReturnType<typeof setTimeout> | undefined;

// The label of every character token as last seen, by item ID
let knownLabels = new Map<string, string>();

// The size of every character token as last seen, by item ID
let knownSizes = new Map<string, string>();

// Everything which determines how large a token is on the map
const getSizeKey = ({ scale, image, grid }: Image) => [scale.x, scale.y, image.width, image.height, grid.dpi].join();

// Tokens which missed an update because someone had them selected
const skippedTokenIds = new Set<string>();

/** The tokens which are selected by anyone in the room */
const getSelectedIds = async () => {
	const [selection, players] = await Promise.all([OBR.player.getSelection(), OBR.party.getPlayers()]);
	return new Set([...selection ?? [], ...players.flatMap(player => player.selection ?? [])]);
};

/** Whether anything which is drawn on the token is different */
const hasChanged = (combatant: CombatantData, cached?: CombatantData) =>
	(["hp", "maxHp", "thp", "hpStatus", "conditions", "isCurrentTurn", "isHidden"] as const).some(key => combatant[key] !== cached?.[key]);

// Updates run one at a time, as overlapping ones would both add the same attachments
let updateQueue: Promise<void> = Promise.resolve();

const nothingShortened: Shortened = { notesHidden: false, nearlyFull: false, groups: [] };

const tokenManager = reactive({
	combatantCache: {} as Record<string, CombatantData>,
	// The combatants in the last fetched initiative
	combatants: {} as Record<string, CombatantData>,
	// What Avrae left out of that initiative
	shortened: nothingShortened,
	// The name of every character token in the scene, by item ID
	tokenNames: new Map<string, string>(),
	// The normalized labels in the scene, which combatants are automatically matched to
	tokenLabels: new Set<string>(),

	get isShortened(): boolean {
		return this.shortened.notesHidden || this.shortened.nearlyFull || this.shortened.groups.length > 0;
	},

	async fetchCombatants() {
		const channelId = room.channelId;
		let combatants: Record<string, CombatantData> = {};
		let shortened = nothingShortened;
		if (channelId !== "") {
			const response = await fetch(`/api/getInit/${channelId}`);
			const data = await response.json();
			// Without an active initiative the API returns { error: "message" }
			if (typeof data.error !== "string")
				({ combatants, shortened } = data);
		}
		if (channelId === room.channelId) {
			this.combatants = combatants;
			this.shortened = shortened;
		}
		return combatants;
	},

	/** Draw the initiative on the tokens. With `onlyIds`, just those tokens are redrawn from scratch. */
	async updateCombatants(onlyIds?: Set<string>) {
		console.log(await OBR.party.getPlayers());
		const combatants = await this.fetchCombatants();
		const combatantNames = Object.keys(combatants);
		// Keep the last state on renamed tokens when there is no combat, like on all other tokens
		if (onlyIds && combatantNames.length === 0)
			return;

		const sceneDpi = await OBR.scene.grid.getDpi();
		const currentAttachments = await OBR.scene.items.getItems<Shape>((item) => {
			const metadata = item.metadata[getPluginId("metadata")];
			return Boolean(isPlainObject(metadata));
		});

		const items = (await OBR.scene.items.getItems(isCharacterToken)).filter(item => !onlyIds || onlyIds.has(item.id));

		const toAdd: Item[] = [];
		const toDelete: string[] = [];
		// Redrawn tokens may show another combatant, so nothing on them can be reused
		const cache = onlyIds ? {} : this.combatantCache;
		if (onlyIds)
			toDelete.push(...currentAttachments.filter(a => onlyIds.has(a.attachedTo ?? "")).map(a => a.id));

		const updateHealth = async (item: Image, boundingBox: BoundingBox, combatant: CombatantData) => {
			const currentHealth = currentAttachments.filter((a) => {
				const metadata = a.metadata[getPluginId("metadata")];
				return Boolean(isPlainObject(metadata) && metadata.isHealth && a.attachedTo === item.id);
			});

			if (combatant.hp !== undefined || combatant.maxHp !== undefined || combatant.thp !== undefined) {
				toAdd.push(...buildHealthToken(item, boundingBox, [combatant.hp || 0, combatant.maxHp || 0, combatant.thp || 0], sceneDpi, combatant.isHidden));
				toDelete.push(...currentHealth.map(a => a.id));
			}

			if (cache[combatant.name]?.hp && !combatant.hp || cache[combatant.name]?.maxHp && !combatant.maxHp || cache[combatant.name]?.thp && !combatant.thp) {
				toDelete.push(...currentHealth.map(a => a.id));
			}
		};

		const updateHealthStatus = async (item: Image, boundingBox: BoundingBox, combatant: CombatantData) => {
			const currentHealthStatuses = currentAttachments.filter((a) => {
				const metadata = a.metadata[getPluginId("metadata")];
				return Boolean(isPlainObject(metadata) && metadata.isHealthStatus && a.attachedTo === item.id);
			});

			if (combatant.hpStatus !== undefined) {
				toAdd.push(...buildHealthStatusToken(item, boundingBox, combatant.hpStatus, sceneDpi, combatant.isHidden));
				toDelete.push(...currentHealthStatuses.map(a => a.id));
			}

			if (cache[combatant.name]?.hpStatus && !combatant.hpStatus) {
				toDelete.push(...currentHealthStatuses.map(a => a.id));
			}
		};

		const updateConditions = async (item: Image, boundingBox: BoundingBox, combatant: CombatantData) => {
			const currentConditions = currentAttachments.filter((a) => {
				const metadata = a.metadata[getPluginId("metadata")];
				return Boolean(isPlainObject(metadata) && metadata.isCondition && a.attachedTo === item.id);
			});

			if (combatant.conditions !== undefined) {
				toAdd.push(...await buildConditionTokens(item, boundingBox, combatant.conditions || ""));
				toDelete.push(...currentConditions.map(a => a.id));
			}

			if (cache[combatant.name]?.conditions && !combatant.conditions) {
				toDelete.push(...currentConditions.map(a => a.id));
			}
		};

		const validTurnCombatants: string[] = [];
		const updateCurrentTurn = async (item: Image, boundingBox: BoundingBox, combatant: CombatantData) => {
			const currentTurn = currentAttachments.filter((a) => {
				const metadata = a.metadata[getPluginId("metadata")];
				return Boolean(isPlainObject(metadata) && metadata.isCurrentTurn && a.attachedTo === item.id);
			});

			if (combatant.isCurrentTurn !== undefined) {
				toAdd.push(...await buildCurrentTurnToken(item, boundingBox));
				toDelete.push(...currentTurn.map(a => a.id));
			}

			if (!combatant.hasOwnProperty("isCurrentTurn")) {
				toDelete.push(...currentTurn.map(a => a.id));
			}
		};

		// A token is still selected while it is being renamed, so only skip selected tokens in regular updates
		const selectedIds = onlyIds ? new Set<string>() : await getSelectedIds();
		for (const item of items) {
			const combatantName = nameLinks.findCombatantName(item, combatantNames);
			if (combatantName === undefined) {
				// The combatant left the combat, so remove what is still on its token.
				// Without any combatants the last state is kept until it is cleared. Redrawn tokens are already emptied above.
				const leftovers = currentAttachments.filter(a => a.attachedTo === item.id);
				if (onlyIds || combatantNames.length === 0 || leftovers.length === 0)
					continue;
				if (selectedIds.has(item.id))
					skippedTokenIds.add(item.id);
				else
					toDelete.push(...leftovers.map(a => a.id));
				continue;
			}

			const combatant = combatants[combatantName];
			if (combatant.isCurrentTurn) {
				validTurnCombatants.push(item.id);
			}
			const cached = cache[combatantName];
			if (selectedIds.has(item.id)) {
				if (hasChanged(combatant, cached))
					skippedTokenIds.add(item.id);
				continue;
			}
			if (onlyIds)
				skippedTokenIds.delete(item.id);

			const boundingBox = await OBR.scene.items.getItemBounds([item.id]);

			// The health is marked as outdated while Avrae does not show it
			const isMarkChanged = combatant.isHidden !== cached?.isHidden;
			if (isMarkChanged || combatant.hp !== cached?.hp || combatant.maxHp !== cached?.maxHp || combatant.thp !== cached?.thp)
				await updateHealth(item, boundingBox, combatant);
			if (isMarkChanged || combatant.hpStatus !== cached?.hpStatus)
				await updateHealthStatus(item, boundingBox, combatant);
			if (combatant.conditions !== cached?.conditions)
				await updateConditions(item, boundingBox, combatant);
			if (combatant.isCurrentTurn !== cached?.isCurrentTurn)
				await updateCurrentTurn(item, boundingBox, combatant);
		}

		if (!onlyIds) {
			toDelete.push(...currentAttachments.filter((a) => {
				const metadata = a.metadata[getPluginId("metadata")];
				return Boolean(isPlainObject(metadata) && metadata.isCurrentTurn && !validTurnCombatants.includes(a.attachedTo || ""));
			}).map(x => x.id));
		}

		if (toAdd.length > 0) {
			await OBR.scene.items.addItems(toAdd);
		}

		if (toDelete.length > 0) {
			await OBR.scene.items.deleteItems([...new Set(toDelete)]);
		}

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
	queueUpdate(update: () => Promise<void>) {
		updateQueue = updateQueue.then(update).catch(error => console.error("Could not update the tokens", error));
	},
	forceUpdate() {
		room.lastUpdateMs = Date.now();
		this.queueUpdate(async () => {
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
				// Everyone in the room gets the same changes. Only let the GM handle them, or attachments are added twice.
				if (await OBR.player.getRole() === "GM")
					await this.updateCombatants(changedIds);
			});
		}, redrawDelayMs);
	},
	/** Remember the names and sizes of all tokens, and redraw the ones which were renamed or resized */
	trackTokens(items: Item[]) {
		const tokens = items.filter(isCharacterToken);
		// Compare the label too: a token without one goes by its item name, but is not matched automatically
		const names = new Map(tokens.map(item => [item.id, getTokenName(item)]));
		const labels = new Map(tokens.map(item => [item.id, item.text.plainText]));
		const sizes = new Map(tokens.map(item => [item.id, getSizeKey(item)]));
		const changed = tokens.filter(({ id }) =>
			knownLabels.has(id) && (
				knownLabels.get(id) !== labels.get(id)
				|| this.tokenNames.get(id) !== names.get(id)
				|| knownSizes.get(id) !== sizes.get(id)
			)
		);

		knownLabels = labels;
		knownSizes = sizes;
		this.tokenNames = names;
		this.tokenLabels = new Set([...labels.values()].map(normalizeName));
		this.redrawTokens(changed.map(item => item.id));
	},
	async init() {
		await nameLinks.init();

		OBR.scene.items.onChange(items => this.trackTokens(items));
		const loadScene = async (isReady: boolean) => this.trackTokens(isReady ? await OBR.scene.items.getItems() : []);
		OBR.scene.onReadyChange(isReady => void loadScene(isReady));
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
			if (parts.every(part => oldParts.includes(part)) || await OBR.player.getRole() !== "GM")
				return;
			await OBR.notification.show("Avrae shortened the initiative, so some tokens show their last known state. Open the extension for details.", "WARNING");
		});

		// Show who can be linked, without waiting for the next update from Discord
		const loadCombatants = () => {
			this.fetchCombatants().catch(error => console.error("Could not load the initiative", error));
		};
		watch(() => room.channelId, loadCombatants);
		loadCombatants();
	},
	async clear(stop?: boolean) {
		const currentAttachments = await OBR.scene.items.getItems<Shape>((item) => {
			const metadata = item.metadata[getPluginId("metadata")];
			return Boolean(isPlainObject(metadata));
		});
		await OBR.scene.items.deleteItems(currentAttachments.map(a => a.id));
		if (stop)
			room.setChannel("", true);
	},
	runEffects() {
		room.lastUpdateMs = Date.now();
		this.queueUpdate(async () => this.updateCombatants());
	}
});

export default tokenManager;

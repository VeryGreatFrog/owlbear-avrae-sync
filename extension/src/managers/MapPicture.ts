import type { Item } from "@owlbear-rodeo/sdk";
import type { MapDistances } from "./MapImage";
import OBR, { isImage } from "@owlbear-rodeo/sdk";
import { reactive, watch } from "vue";
import { getPluginId, isPlainObject } from "../helper";
import { socket } from "../socket";
import room from "./ChannelConnection";
import { measureDistances } from "./Distances";
import { describePositions, drawMap, MapUnavailableError, TokenNotVisibleError } from "./MapImage";
import nameLinks from "./NameLinks";
import tokenManager from "./TokenManager";

// How long to wait after a turn, as Avrae often changes a few things at once
const turnDelayMs = 1500;
// How long tokens have to stand still before their move is posted, as a move often takes a few steps
const moveDelayMs = 6000;
// The server refuses pictures which follow each other faster than this
const retryDelayMs = 4000;
const maxRetries = 2;
const quality = 0.85;

interface SavedLink {
	/** Allows this browser to post in the channel, so it is never saved in the room, where players could read it */
	token: string;
	/** Whether the map is shared at all */
	isOn: boolean;
	/** Whether a picture is posted at every turn and after tokens move, instead of only when someone asks for it in Discord */
	isAutomatic: boolean;
	/** Whether to add a second picture of the tokens when they are small on the map */
	hasCloseUp: boolean;
	/** The turn of the last picture, so that reopening the room does not post it again */
	lastTurn: string;
	/** Where the tokens were in the last picture, so that only moves which players can see post a new one */
	lastPositions: string;
}

/** Why a picture is posted. Those after a turn or a move are tried again when they came too soon. */
type PostReason = "manual" | "turn" | "move" | "request";

const getStorageKey = (channelId: string) => getPluginId(`map/${channelId}`);

const readLink = (channelId: string): SavedLink => {
	const empty = { token: "", isOn: false, isAutomatic: true, hasCloseUp: true, lastTurn: "", lastPositions: "" };
	try {
		const saved: unknown = JSON.parse(localStorage.getItem(getStorageKey(channelId)) ?? "null");
		return isPlainObject(saved) ? { ...empty, ...saved } : empty;
	}
	catch {
		return empty;
	}
};

const problems: Record<string, string> = {
	noCombat: "There is no active combat in this channel.",
	permissions: "The sync bot may not post pictures in this channel. Use /map link there to see what is missing.",
	unlinked: "This channel is no longer linked. Get a new code to link it again.",
	tooSoon: "A picture was just posted. Try again in a few seconds.",
	expired: "Someone asked for the map in Discord, but drawing it took too long."
};

/** Everything in the scene which decides what players see. With a character, the picture and the distances are about that one. */
const readScene = async (character?: string) => {
	if (!await OBR.scene.isReady())
		throw new MapUnavailableError("Open a scene first.");
	const { scene } = OBR;
	const [items, localItems, metadata, isFilled, fogColor, dpi, type, color, opacity, lineType] = await Promise.all([
		scene.items.getItems(),
		scene.local.getItems(),
		scene.getMetadata(),
		scene.fog.getFilled(),
		scene.fog.getColor(),
		scene.grid.getDpi(),
		scene.grid.getType(),
		scene.grid.getColor(),
		scene.grid.getOpacity(),
		scene.grid.getLineType()
	]);
	const combatantNames = Object.keys(tokenManager.combatants);
	// The server can know a combatant a moment earlier
	if (character !== undefined && !combatantNames.includes(character))
		combatantNames.push(character);
	const combatants = items.filter(isImage).filter(item => item.layer === "CHARACTER").flatMap((item) => {
		const name = nameLinks.findCombatantName(item, combatantNames);
		return name === undefined ? [] : [{ id: item.id, name, isCurrentTurn: Boolean(tokenManager.combatants[name]?.isCurrentTurn) }];
	});
	const centerIds = character === undefined ? undefined : new Set(combatants.filter(({ name }) => name === character).map(({ id }) => id));
	const fogItems = items.filter(item => item.layer === "FOG");
	const bounds = await Promise.all(fogItems.map(async ({ id }) => [id, await scene.items.getItemBounds([id])] as const));
	return {
		items,
		localItems,
		metadata,
		combatantIds: new Set(combatants.map(({ id }) => id)),
		centerIds,
		currentTurnIds: centerIds ?? new Set(combatants.filter(({ isCurrentTurn }) => isCurrentTurn).map(({ id }) => id)),
		measure: measureDistances,
		fogBounds: new Map(bounds),
		fog: { isFilled, color: fogColor },
		grid: { dpi, type, color, opacity, lineType }
	};
};

const toJpeg = async (canvas: HTMLCanvasElement) => new Promise<Blob>((resolve, reject) =>
	canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("Could not save the picture")), "image/jpeg", quality));

/** The pictures as files: the whole map, and the close-up if there is one. With the distances which go with them, and where the tokens are. */
const makePictures = async (hasCloseUp: boolean) => {
	const { whole, closeUp, distances, positions } = await drawMap(await readScene(), hasCloseUp);
	return { pictures: await Promise.all([whole, ...closeUp ? [closeUp] : []].map(toJpeg)), distances, positions };
};

/** Make the picture around one character, and send it for the person who asked. Returns what the server has to know. */
const sendPersonal = async (channelId: string, token: string, requestId: string, character: string) => {
	if (token === "" || await OBR.player.getRole() !== "GM")
		return "failed";
	try {
		const { whole, distances } = await drawMap(await readScene(character));
		const body = new FormData();
		body.append("whole", await toJpeg(whole));
		body.append("requestId", requestId);
		if (distances !== undefined)
			body.append("distances", JSON.stringify(distances));
		if (channelId !== room.channelId)
			return "failed";
		const response = await fetch(`/api/map/picture/${channelId}`, { method: "POST", headers: { Authorization: `Bearer ${token}` }, body });
		return response.ok ? "posted" : "failed";
	}
	catch (error) {
		if (error instanceof TokenNotVisibleError)
			return "notVisible";
		if (error instanceof MapUnavailableError)
			mapPicture.problem = error.message;
		else
			console.error("Could not make a personal map", error);
		return "failed";
	}
};

const describeError = (error: unknown) => {
	if (error instanceof MapUnavailableError)
		return error.message;
	console.error("Could not make the map picture", error);
	return "Something went wrong with the picture of the map.";
};

/** Which turn it is, or nothing when there is no combat or nobody had a turn yet */
const getTurn = () => {
	const names = Object.values(tokenManager.combatants).filter(({ isCurrentTurn }) => isCurrentTurn).map(({ name }) => name);
	return tokenManager.combatStatus === "active" && names.length > 0 ? JSON.stringify([tokenManager.round, ...names]) : "";
};

// Several players can ask for their map at once, so draw them one after another
let personalQueue: Promise<unknown> = Promise.resolve();
let timer: ReturnType<typeof setTimeout> | undefined;
let moveTimer: ReturnType<typeof setTimeout> | undefined;
// Where the visible tokens were at the last change in the scene, also those in the fog
let knownPositions = "";

const mapPicture = reactive({
	token: "",
	isOn: false,
	isAutomatic: true,
	hasCloseUp: true,
	lastTurn: "",
	lastPositions: "",
	isBusy: false,
	/** Why the last picture was not posted */
	problem: "",
	lastPostedMs: 0,
	/** The addresses of pictures which are only shown to the GM */
	previewUrls: [] as string[],
	previewDistances: undefined as MapDistances | undefined,

	get nextTry() {
		return this.isAutomatic ? "The next turn tries again." : "Use /map show in Discord to try again.";
	},

	save() {
		try {
			const key = getStorageKey(room.channelId);
			if (this.token === "")
				localStorage.removeItem(key);
			else
				localStorage.setItem(key, JSON.stringify({ token: this.token, isOn: this.isOn, isAutomatic: this.isAutomatic, hasCloseUp: this.hasCloseUp, lastTurn: this.lastTurn, lastPositions: this.lastPositions } satisfies SavedLink));
		}
		catch {
			// Some browsers block this inside Owlbear. The link then works until the room is closed.
		}
	},
	load() {
		clearTimeout(timer);
		clearTimeout(moveTimer);
		this.closePreview();
		this.problem = "";
		this.lastPostedMs = 0;
		Object.assign(this, readLink(room.channelId));
	},
	closePreview() {
		this.previewUrls.forEach(url => URL.revokeObjectURL(url));
		this.previewUrls = [];
		this.previewDistances = undefined;
	},

	/** Link this browser to the channel with a code from Discord. Returns what is wrong, if anything. */
	async link(code: string) {
		const { channelId } = room;
		try {
			const response = await fetch("/api/map/link", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ code, channelId })
			});
			if (response.status === 429)
				return "Too many attempts. Wait a minute and try again.";
			const data = await response.json();
			if (data.error === "channel")
				return "This code is for another channel. Use /map link in the channel which is selected above.";
			if (typeof data.token !== "string")
				return "This code is wrong or no longer works. Use /map link in Discord to get a new one.";
			if (channelId === room.channelId) {
				Object.assign(this, { token: data.token, isOn: false, lastTurn: "", lastPositions: "", problem: "" });
				this.save();
			}
			return "";
		}
		catch {
			return "Can't reach Initiative Leap. Try again later.";
		}
	},
	async unlink() {
		const { token } = this;
		clearTimeout(timer);
		clearTimeout(moveTimer);
		this.closePreview();
		Object.assign(this, { token: "", isOn: false, lastTurn: "", lastPositions: "", problem: "" });
		this.save();
		await fetch(`/api/map/link/${room.channelId}`, { method: "DELETE", headers: { Authorization: `Bearer ${token}` } })
			.catch(error => console.error("Could not remove the link on the server", error));
	},

	/** Show the GM what would be posted */
	async preview() {
		this.isBusy = true;
		this.problem = "";
		this.closePreview();
		try {
			const { pictures, distances } = await makePictures(this.hasCloseUp);
			this.previewDistances = distances;
			this.previewUrls = pictures.map(picture => URL.createObjectURL(picture));
		}
		catch (error) {
			this.problem = describeError(error);
		}
		this.isBusy = false;
	},

	async setCloseUp(hasCloseUp: boolean) {
		this.hasCloseUp = hasCloseUp;
		this.save();
		// Keep showing what would be posted
		if (this.previewUrls.length > 0)
			await this.preview();
	},

	start() {
		this.isOn = true;
		this.closePreview();
		this.save();
		if (this.isAutomatic)
			void this.post();
	},
	/** Choose between posting at every turn and move, and only when someone asks for it in Discord */
	setAutomatic(isAutomatic: boolean) {
		clearTimeout(timer);
		clearTimeout(moveTimer);
		this.isAutomatic = isAutomatic;
		this.save();
		if (this.isOn && isAutomatic && getTurn() !== "")
			void this.post();
	},
	/** Tell the server what this tab can post, so that it knows when there is no tab which can */
	async report() {
		const { channelId } = room;
		const { token } = this;
		if (!socket.connected || await OBR.player.getRole() !== "GM")
			return;
		const mode = this.isOn ? this.isAutomatic ? "automatic" : "request" : "off";
		socket.emit("mapSharing", { channelId, token, mode }, (answer: unknown) => {
			if (answer !== "unlinked" || channelId !== room.channelId || token !== this.token)
				return;
			Object.assign(this, { token: "", isOn: false, problem: problems.unlinked });
			this.save();
		});
	},
	stop() {
		clearTimeout(timer);
		clearTimeout(moveTimer);
		this.isOn = false;
		this.save();
	},

	/** Post the map as it is now. After a move, only when players can see that something moved. The ID is that of a request from Discord. */
	async post(reason: PostReason = "manual", retries = 0, requestId = "") {
		const { channelId } = room;
		const { token } = this;
		if (token === "" || await OBR.player.getRole() !== "GM")
			return;
		const turn = getTurn();
		this.isBusy = true;
		try {
			const { pictures: [whole, closeUp], distances, positions } = await makePictures(this.hasCloseUp);
			// Posting after the move of a token in the fog would tell players that there is one
			if (reason === "move" && positions === this.lastPositions)
				return;
			const body = new FormData();
			body.append("whole", whole);
			if (closeUp !== undefined)
				body.append("closeUp", closeUp);
			if (distances !== undefined)
				body.append("distances", JSON.stringify(distances));
			if (requestId !== "")
				body.append("requestId", requestId);
			// The channel or the permission of the GM can change while the images are loading
			if (channelId !== room.channelId || token !== this.token || (reason !== "manual" && !this.isOn) || ((reason === "turn" || reason === "move") && !this.isAutomatic))
				return;
			const response = await fetch(`/api/map/picture/${channelId}`, {
				method: "POST",
				headers: { Authorization: `Bearer ${token}` },
				body
			});
			if (channelId !== room.channelId || token !== this.token)
				return;
			if (response.ok) {
				Object.assign(this, { problem: "", lastPostedMs: Date.now(), lastTurn: turn, lastPositions: positions });
				this.save();
				return;
			}
			const { error } = await response.json().catch(() => ({ error: "" }));
			if (error === "tooSoon" && (reason === "turn" || reason === "move") && retries < maxRetries) {
				clearTimeout(reason === "turn" ? timer : moveTimer);
				const retry = setTimeout(() => void this.post(reason, retries + 1), retryDelayMs);
				if (reason === "turn")
					timer = retry;
				else
					moveTimer = retry;
				return;
			}
			if (error === "unlinked") {
				Object.assign(this, { token: "", isOn: false });
				this.save();
			}
			this.problem = problems[error] ?? `The picture could not be posted in Discord. ${this.nextTry}`;
		}
		catch (error) {
			this.problem = error instanceof TypeError ? `Can't reach Initiative Leap. ${this.nextTry}` : describeError(error);
		}
		finally {
			this.isBusy = false;
		}
	},

	/** Post the map again once the tokens stand still. The items may include hidden ones. */
	trackMoves(items: Item[]) {
		const positions = describePositions(items.filter(({ visible }) => visible));
		if (positions === knownPositions)
			return;
		knownPositions = positions;
		if (this.isOn && this.isAutomatic && getTurn() !== "")
			this.queueMove();
	},
	queueMove() {
		clearTimeout(moveTimer);
		moveTimer = setTimeout(() => {
			// The combat can end while waiting
			if (!this.isOn || !this.isAutomatic || getTurn() === "")
				return;
			if (this.isBusy)
				this.queueMove();
			else
				void this.post("move");
		}, moveDelayMs);
	},

	init() {
		OBR.scene.items.onChange(items => this.trackMoves(items));
		watch(() => room.channelId, () => this.load(), { immediate: true });
		watch(() => [room.channelId, this.token, this.isOn, this.isAutomatic], () => void this.report(), { immediate: true });
		socket.on("connect", () => void this.report());
		// Someone asked for the map in Discord. The server waits until this is answered.
		socket.on("drawMap", async ({ channelId, requestId, character }: { channelId: string; requestId: string; character?: string }, answer: (outcome?: string) => void) => {
			if (character !== undefined && channelId === room.channelId && this.isOn) {
				const { token } = this;
				const picture = personalQueue.then(async () => sendPersonal(channelId, token, requestId, character));
				personalQueue = picture.catch(() => {});
				answer(await picture.catch(() => "failed"));
				return;
			}
			if (channelId === room.channelId && this.isOn)
				await this.post("request", 0, requestId);
			answer();
		});
		watch(getTurn, (turn) => {
			if (!this.isOn || !this.isAutomatic || turn === "" || turn === this.lastTurn)
				return;
			clearTimeout(timer);
			// The picture of the turn shows these moves too
			clearTimeout(moveTimer);
			timer = setTimeout(() => {
				// Wait for the health and turn markers, which are drawn first
				tokenManager.queueUpdate(async () => void this.post("turn"));
			}, turnDelayMs);
		});
	}
});

export default mapPicture;

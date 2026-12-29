import type { Item, Metadata } from "@owlbear-rodeo/sdk";
import type { MapDistances } from "./MapImage";
import OBR from "@owlbear-rodeo/sdk";
import { reactive, watch } from "vue";
import { getPluginId, isPlayerGM } from "../helper";
import { socket } from "../socket";
import room from "./ChannelConnection";
import { describePositions, drawMap } from "./MapImage";
import { emptyLink, parseRoomUrl, readLink, saveLink, uploadPictures } from "./MapLink";
import { readScene } from "./MapReader";
import { MapUnavailableError, TokenNotVisibleError } from "./MapScene";
import tokenManager from "./TokenManager";

// How long to wait after a turn, as Avrae often changes a few things at once
const turnDelayMs = 1500;
// How long tokens have to stand still before their move is posted, as a move often takes a few steps
const moveDelayMs = 6000;
// The server refuses pictures which follow each other faster than this
const retryDelayMs = 4000;
const maxRetries = 2;
const quality = 0.85;

/** Why a picture is posted. Those after a turn or a move are tried again when they came too soon. */
type PostReason = "manual" | "turn" | "move" | "request";

const roomUrlKey = getPluginId("roomUrl");

const problems: Record<string, string> = {
	noCombat: "There is no active combat in this channel.",
	permissions: "The sync bot may not post pictures in this channel. Use /map link there to see what is missing.",
	unlinked: "This channel is no longer linked. Get a new code to link it again.",
	tooSoon: "A picture was just posted. Try again in a few seconds.",
	expired: "Someone asked for the map in Discord, but drawing it took too long."
};

const toJpeg = async (canvas: HTMLCanvasElement) => new Promise<Blob>((resolve, reject) =>
	canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("Could not save the picture")), "image/jpeg", quality));

/** The pictures as files: the whole map, and the close-up if there is one. With the distances which go with them, and where the tokens are. */
const makePictures = async (hasCloseUp: boolean) => {
	const { whole, closeUp, distances, positions } = await drawMap(await readScene(), hasCloseUp);
	return { pictures: await Promise.all((closeUp ? [whole, closeUp] : [whole]).map(toJpeg)), distances, positions };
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
// What is going to be posted, by the reason for it
const timers: { turn?: ReturnType<typeof setTimeout>; move?: ReturnType<typeof setTimeout> } = {};
const clearTimers = () => {
	clearTimeout(timers.turn);
	clearTimeout(timers.move);
};
// Where the visible tokens were at the last change in the scene, also those in the fog
let knownPositions = "";

const noPreview: { previewUrls: string[]; previewDistances?: MapDistances } = { previewUrls: [], previewDistances: undefined };

const mapPicture = reactive({
	...emptyLink,
	/** The address of this room, for the link in Discord. The GM has to enter it, as Owlbear gives extensions another ID than the one in it. */
	roomUrl: "",
	isBusy: false,
	/** Why the last picture was not posted */
	problem: "",
	lastPostedMs: 0,
	/** The addresses of pictures which are only shown to the GM, and the distances which go with them */
	...noPreview,

	/** Whether turns and moves are posted now */
	get isFollowing(): boolean {
		return this.isOn && this.isAutomatic && getTurn() !== "";
	},
	get nextTry(): string {
		return this.isAutomatic ? "The next turn tries again." : "Use /map show in Discord to try again.";
	},

	save() {
		saveLink(room.channelId, this);
	},
	load() {
		clearTimers();
		this.closePreview();
		this.problem = "";
		this.lastPostedMs = 0;
		Object.assign(this, readLink(room.channelId));
	},
	closePreview() {
		this.previewUrls.forEach(url => URL.revokeObjectURL(url));
		Object.assign(this, noPreview);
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
		clearTimers();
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
		clearTimers();
		this.isAutomatic = isAutomatic;
		this.save();
		if (this.isFollowing)
			void this.post();
	},
	/** Save the address in the room, so that it is only entered once. Returns what is wrong, if anything. */
	async setRoomUrl(input: string) {
		const roomUrl = parseRoomUrl(input);
		if (roomUrl === "")
			return "This is not the address of an Owlbear room. It looks like https://www.owlbear.rodeo/room/abc123/Name.";
		try {
			await OBR.room.setMetadata({ [roomUrlKey]: roomUrl });
			this.roomUrl = roomUrl;
			return "";
		}
		catch (error) {
			console.error("Could not save the address of the room", error);
			return "Could not save the address. Try again.";
		}
	},
	/** Tell the server what this tab can post, so that it knows when there is no tab which can */
	async report() {
		const { channelId } = room;
		const { token } = this;
		if (!socket.connected || !await isPlayerGM())
			return;
		const activeMode = this.isAutomatic ? "automatic" : "request";
		const mode = this.isOn ? activeMode : "off";
		socket.emit("mapSharing", { channelId, token, mode, roomUrl: this.roomUrl }, (answer: unknown) => {
			if (answer !== "unlinked" || channelId !== room.channelId || token !== this.token)
				return;
			Object.assign(this, { token: "", isOn: false, problem: problems.unlinked });
			this.save();
		});
	},
	stop() {
		clearTimers();
		this.isOn = false;
		this.save();
	},

	/** Post the map as it is now. After a move, only when players can see that something moved. The ID is that of a request from Discord. */
	async post(reason: PostReason = "manual", requestId?: string, retries = 0) {
		const { channelId } = room;
		const { token } = this;
		if (token === "" || !await isPlayerGM())
			return;
		const turn = getTurn();
		const isAutomaticPost = reason === "turn" || reason === "move";
		this.isBusy = true;
		try {
			const { pictures: [whole, closeUp], distances, positions } = await makePictures(this.hasCloseUp);
			// Posting after the move of a token in the fog would tell players that there is one
			if (reason === "move" && positions === this.lastPositions)
				return;
			// The channel or the permission of the GM can change while the images are loading
			if (channelId !== room.channelId || token !== this.token || (reason !== "manual" && !this.isOn) || (isAutomaticPost && !this.isAutomatic))
				return;
			const response = await uploadPictures(channelId, token, { whole, closeUp, distances, requestId });
			if (channelId !== room.channelId || token !== this.token)
				return;
			if (response.ok) {
				Object.assign(this, { problem: "", lastPostedMs: Date.now(), lastTurn: turn, lastPositions: positions });
				this.save();
				return;
			}
			const { error } = await response.json().catch(() => ({ error: "" }));
			if (error === "tooSoon" && isAutomaticPost && retries < maxRetries) {
				clearTimeout(timers[reason]);
				timers[reason] = setTimeout(() => void this.post(reason, undefined, retries + 1), retryDelayMs);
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

	/** Make the picture around one character, and send it for the person who asked. Returns what the server has to know. */
	async sendPersonal(channelId: string, token: string, requestId: string, character: string) {
		if (token === "" || !await isPlayerGM())
			return "failed";
		try {
			const { whole, distances } = await drawMap(await readScene(character));
			const picture = await toJpeg(whole);
			if (channelId !== room.channelId)
				return "failed";
			const response = await uploadPictures(channelId, token, { whole: picture, distances, requestId });
			return response.ok ? "posted" : "failed";
		}
		catch (error) {
			if (error instanceof TokenNotVisibleError)
				return "notVisible";
			if (error instanceof MapUnavailableError)
				this.problem = error.message;
			else
				console.error("Could not make a personal map", error);
			return "failed";
		}
	},
	/** Someone asked for the map in Discord. Returns what the server has to know, if anything. */
	async answerRequest({ channelId, requestId, character }: { channelId: string; requestId: string; character?: string }) {
		if (channelId !== room.channelId || !this.isOn)
			return undefined;
		if (character === undefined) {
			await this.post("request", requestId);
			return undefined;
		}
		const { token } = this;
		const picture = personalQueue.then(async () => this.sendPersonal(channelId, token, requestId, character)).catch(() => "failed");
		personalQueue = picture;
		return picture;
	},

	/** Post the map again once the tokens stand still. The items may include hidden ones. */
	trackMoves(items: Item[]) {
		const positions = describePositions(items.filter(({ visible }) => visible));
		if (positions === knownPositions)
			return;
		knownPositions = positions;
		if (this.isFollowing)
			this.queueMove();
	},
	queueMove() {
		clearTimeout(timers.move);
		timers.move = setTimeout(() => {
			// The combat can end while waiting
			if (!this.isFollowing)
				return;
			if (this.isBusy)
				this.queueMove();
			else
				void this.post("move");
		}, moveDelayMs);
	},

	init() {
		const loadRoomUrl = (metadata: Metadata) => {
			this.roomUrl = parseRoomUrl(metadata[roomUrlKey]);
		};
		OBR.room.onMetadataChange(loadRoomUrl);
		void OBR.room.getMetadata().then(loadRoomUrl);
		OBR.scene.items.onChange(items => this.trackMoves(items));
		watch(() => room.channelId, () => this.load(), { immediate: true });
		watch(() => [room.channelId, this.token, this.isOn, this.isAutomatic, this.roomUrl], () => void this.report(), { immediate: true });
		socket.on("connect", () => void this.report());
		// The server waits until this is answered
		socket.on("drawMap", async (request, answer: (outcome?: string) => void) => answer(await this.answerRequest(request)));
		watch(getTurn, (turn) => {
			if (!this.isOn || !this.isAutomatic || turn === "" || turn === this.lastTurn)
				return;
			// The picture of the turn shows the moves before it too
			clearTimers();
			timers.turn = setTimeout(() => {
				// Wait for the health and turn markers, which are drawn first
				tokenManager.queueUpdate(async () => void this.post("turn"));
			}, turnDelayMs);
		});
	}
});

export default mapPicture;

import type { AdminOverview, AdminSignedOut, AdminSignInProblem } from "../types";
import { onMounted, onUnmounted, ref } from "vue";
import { openDiscord, problems, redirectUri, takeCode } from "./signIn";

const refreshMs = 30_000;
const timeoutMs = 20_000;

/** What the page shows now */
type View = "loading" | "signedOut" | "overview";

const request = async (path: string, options: RequestInit = {}) =>
	fetch(`/api/admin/${path}`, { ...options, signal: AbortSignal.timeout(timeoutMs) });

/** The data of the admin page, which is kept up to date, and signing in to see it */
export const useOverview = () => {
	const view = ref<View>("loading");
	const overview = ref<AdminOverview>();
	const signedOut = ref<AdminSignedOut>();
	const loadedAt = ref(0);
	/** What went wrong with the last thing that was tried, or empty */
	const problem = ref("");
	let timer: ReturnType<typeof setTimeout> | undefined;

	const load = async () => {
		clearTimeout(timer);
		try {
			const response = await request("overview");
			if (response.status === 401) {
				overview.value = undefined;
				signedOut.value = await response.json() as AdminSignedOut;
				view.value = "signedOut";
				return;
			}
			if (!response.ok)
				throw new Error(`The server responded with status ${response.status}`);
			overview.value = await response.json() as AdminOverview;
			loadedAt.value = Date.now();
			view.value = "overview";
			problem.value = "";
		}
		catch (error) {
			console.error("Could not load the overview", error);
			problem.value = "The backend can't be reached. Trying again every 30 seconds.";
		}
		timer = setTimeout(() => void load(), refreshMs);
	};

	/** Finish signing in with the code from Discord */
	const sendCode = async (code: string) => {
		try {
			const response = await request("session", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ code, redirectUri })
			});
			if (!response.ok) {
				const { error } = await response.json() as { error: AdminSignInProblem };
				problem.value = problems[error] ?? "Could not sign in. Try again.";
			}
		}
		catch (error) {
			console.error("Could not sign in", error);
			problem.value = "The backend can't be reached. Try again.";
		}
	};

	/** Do something which changes what is on the page */
	const change = async (path: string) => {
		try {
			const response = await request(path, { method: "DELETE" });
			if (!response.ok && response.status !== 401)
				throw new Error(`The server responded with status ${response.status}`);
			await load();
		}
		catch (error) {
			console.error("Could not change this", error);
			problem.value = "That did not work. Try again.";
		}
	};

	/** Let the bot send a message to who is signed in. Returns whether that worked. */
	const sendTest = async () => {
		try {
			return (await request("message", { method: "POST" })).ok;
		}
		catch (error) {
			console.error("Could not send a test message", error);
			return false;
		}
	};

	onMounted(async () => {
		const code = takeCode();
		if (code !== undefined)
			await sendCode(code);
		await load();
	});
	onUnmounted(() => clearTimeout(timer));

	return {
		view,
		overview,
		loadedAt,
		problem,
		load,
		signedOut,
		/** Go to Discord. The bot may have connected since the page was opened, so look again first. */
		signIn: async () => {
			problem.value = "";
			await load();
			if (signedOut.value?.clientId !== undefined)
				openDiscord(signedOut.value.clientId);
			else if (problem.value === "")
				problem.value = problems.notReady;
		},
		sendTest,
		signOut: async () => change("session"),
		removeProblem: async (key: string) => change(`problems/${key}`)
	};
};

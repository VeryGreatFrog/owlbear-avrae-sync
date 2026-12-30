/* Signs in to the admin page with Discord, which sends the browser back here with a code for the backend */
import type { AdminSignInProblem } from "../types";

const stateKey = "initiative-leap-admin-state";

/** Where Discord sends the browser back to. This has to be one of the redirects in the Discord developer portal. */
export const redirectUri = new URL("/admin.html", window.location.origin).href;

export const problems: Record<AdminSignInProblem, string> = {
	notOwner: "Only the owner of the Discord bot can see this page, and that is not this Discord account.",
	expired: "That took too long, or was used before. Sign in again.",
	wrongSecret: "Discord does not accept DISCORD_CLIENT_SECRET in backend/.env. Copy it again and restart the backend.",
	notReady: "The bot is not connected to Discord yet. Try again in a moment.",
	discord: "Discord can't be reached right now. Try again in a moment.",
	tooMany: "Too many attempts. Try again in 15 minutes."
};

export const openDiscord = (clientId: string) => {
	const state = crypto.randomUUID();
	sessionStorage.setItem(stateKey, state);
	const query = new URLSearchParams({ response_type: "code", client_id: clientId, scope: "identify", redirect_uri: redirectUri, state, prompt: "none" });
	window.location.assign(`https://discord.com/oauth2/authorize?${query}`);
};

/** The code, when Discord just sent the browser back here. It works once, so it is also removed from the address. */
export const takeCode = () => {
	const query = new URLSearchParams(window.location.search);
	if (!query.has("state"))
		return undefined;
	const state = sessionStorage.getItem(stateKey);
	sessionStorage.removeItem(stateKey);
	window.history.replaceState(null, "", window.location.pathname);
	// Otherwise, someone else could have made this link
	return state !== null && query.get("state") === state ? query.get("code") ?? undefined : undefined;
};

import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { Team } from "discord.js";
import { rateLimit } from "express-rate-limit";
import { getReadyClient } from "../discord-bot/readyClient.js";
import { isRecord } from "../helper.js";
import { app } from "./app.js";
const discordApi = "https://discord.com/api/v10";
const discordTimeoutMs = 10_000;
const sessionMs = 30 * 24 * 60 * 60 * 1000;
const cookieName = "initiative-leap-admin";
const cookiePath = "/api/admin";
const getSecret = () => process.env.DISCORD_CLIENT_SECRET ?? "";
// Only the backend knows this one, and it is always set when there is something to see. A new token signs everyone out.
const getSessionKey = () => process.env.DISCORD_BOT_TOKEN ?? "";
/** Compare without giving away through the time it takes how much was right */
const isSame = (a, b) => {
    const [first, second] = [a, b].map(value => createHash("sha256").update(value).digest());
    return timingSafeEqual(first, second);
};
const sign = (expiresAt) => createHmac("sha256", getSessionKey()).update(`admin session ${expiresAt}`).digest("base64url");
const createSession = () => {
    const expiresAt = String(Date.now() + sessionMs);
    return `${expiresAt}.${sign(expiresAt)}`;
};
const isSession = (value) => {
    const [expiresAt = "", signature = ""] = value.split(".");
    return getSessionKey() !== "" && Number(expiresAt) > Date.now() && isSame(signature, sign(expiresAt));
};
const getCookie = (req) => req.get("Cookie")?.split(/; */).find(cookie => cookie.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1) ?? "";
/** Only let the owner of the bot pass */
export const requireAdmin = (req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    if (isSession(getCookie(req))) {
        next();
        return;
    }
    const answer = { error: "signedOut", hasSecret: getSecret() !== "", clientId: getReadyClient()?.application.id };
    res.status(401).json(answer);
};
/** Ask Discord who made this code, or why that is not known. Discord only accepts it with the address it was made for. */
const getUserId = async (clientId, code, redirectUri) => {
    const response = await fetch(`${discordApi}/oauth2/token`, {
        method: "POST",
        headers: { Authorization: `Basic ${btoa(`${clientId}:${getSecret()}`)}` },
        body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: redirectUri }),
        signal: AbortSignal.timeout(discordTimeoutMs)
    });
    const answer = await response.json();
    const { access_token: token, error } = isRecord(answer) ? answer : {};
    if (error === "invalid_client")
        return { error: "wrongSecret" };
    if (error === "invalid_grant")
        return { error: "expired" };
    if (!response.ok || typeof token !== "string")
        throw new Error(`Discord answered with status ${response.status}`);
    const userResponse = await fetch(`${discordApi}/users/@me`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(discordTimeoutMs)
    });
    const user = await userResponse.json();
    if (!userResponse.ok || !isRecord(user) || typeof user.id !== "string")
        throw new Error(`Discord answered with status ${userResponse.status}`);
    return { userId: user.id };
};
/** Why this code does not give access, or nothing when it is from the owner of the bot */
const checkCode = async (code, redirectUri) => {
    const client = getReadyClient();
    if (!client || getSecret() === "")
        return "notReady";
    const result = await getUserId(client.application.id, code, redirectUri);
    if ("error" in result)
        return result.error;
    const { owner } = await client.application.fetch();
    const ownerId = owner instanceof Team ? owner.ownerId : owner?.id;
    return ownerId === result.userId ? undefined : "notOwner";
};
export const initAdminSession = () => {
    const limit = rateLimit({ windowMs: 15 * 60_000, max: 10, skipSuccessfulRequests: true, message: { error: "tooMany" } });
    app.post("/api/admin/session", limit, async (req, res) => {
        const body = req.body;
        const { code, redirectUri } = isRecord(body) ? body : {};
        if (typeof code !== "string" || typeof redirectUri !== "string") {
            res.status(400).json({ error: "expired" });
            return;
        }
        let problem;
        try {
            problem = await checkCode(code, redirectUri);
        }
        catch (error) {
            console.error("Could not sign in to the admin page with Discord: ", error);
            problem = "discord";
        }
        if (problem !== undefined) {
            res.status(problem === "discord" ? 502 : 403).json({ error: problem });
            return;
        }
        // Not readable by scripts, and never sent along by other websites
        res.cookie(cookieName, createSession(), { httpOnly: true, sameSite: "strict", secure: req.secure, maxAge: sessionMs, path: cookiePath });
        res.status(204).end();
    });
    app.delete("/api/admin/session", (_req, res) => {
        res.clearCookie(cookieName, { path: cookiePath });
        res.status(204).end();
    });
};

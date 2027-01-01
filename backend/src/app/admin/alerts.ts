/* Tells the owner of the bot in Discord what goes wrong, so that they do not have to look at the admin page for it */
import type { Dependency } from "../../contract.js";
import type { Problem } from "../../database/admin/problems.js";
import { onNewProblems } from "../../database/admin/problems.js";
import { getOwnerId } from "../../discord-bot/owner.js";
import { getReadyClient } from "../../discord-bot/readyClient.js";
import { createQueue } from "../../helper.js";
import { getOutages, onStatusChange } from "../status.js";

// Problems often come together, so wait a moment for the others
const gatherMs = 30_000;
// A bad day should not fill the chat
const problemIntervalMs = 10 * 60_000;
const maxListed = 5;
const maxLength = 200;
const outageAfterMs = 3 * 60_000;
// For while Discord can't be reached
const maxWaiting = 10;

/** Send a message to the owner. Fails when Discord does not accept it, like when they do not allow direct messages. */
export const sendToOwner = async (content: string) => {
	const ownerId = await getOwnerId();
	if (ownerId === undefined)
		throw new Error("The bot has no owner, or is not logged in");
	await getReadyClient()?.users.send(ownerId, { content, allowedMentions: { parse: [] } });
};

const waiting: string[] = [];
const sendQueue = createQueue();

const sendWaiting = async () => sendQueue(async () => {
	while (waiting.length > 0 && getReadyClient() && !getOutages().includes("discord")) {
		const content = waiting.shift()!;
		// This is a new problem only once, so it does not go around in circles
		await sendToOwner(content).catch(error => console.error("Could not send a direct message to the owner of the bot: ", error));
	}
});

const queueMessage = (content: string) => {
	if (waiting.length < maxWaiting)
		waiting.push(content);
	void sendWaiting();
};

const newProblems: Problem[] = [];
let problemTimer: ReturnType<typeof setTimeout> | undefined;
let lastSentAt = 0;

/** The message as code, as anyone can make up a problem of the extension, with links in it */
const describeProblem = ({ source, message }: Problem) => {
	const text = message.replaceAll("`", "'");
	return `- ${source === "backend" ? "Backend" : "Extension"}: \`${text.length > maxLength ? `${text.slice(0, maxLength)}…` : text}\``;
};

const reportProblems = () => {
	problemTimer = undefined;
	lastSentAt = Date.now();
	const problems = newProblems.splice(0);
	queueMessage([
		problems.length === 1 ? "⚠️ **New problem in Initiative Leap**" : `⚠️ **${problems.length} new problems in Initiative Leap**`,
		...problems.slice(0, maxListed).map(describeProblem),
		...problems.length > maxListed ? [`- And ${problems.length - maxListed} more`] : [],
		"The details are on the admin page. I only tell you about each problem once, until you clear it there."
	].join("\n"));
};

const names = { database: "my database", discord: "Discord" };
const outages = new Map<Dependency, { since: number; isLong: boolean; timer: ReturnType<typeof setTimeout> }>();

const formatTime = (time: number) => `<t:${Math.round(time / 1000)}:t>`;

const startOutage = (dependency: Dependency) => {
	const since = Date.now();
	const timer = setTimeout(() => {
		outages.set(dependency, { since, isLong: true, timer });
		// Nothing can be sent during an outage of Discord, so that one is only reported afterwards
		if (dependency !== "discord")
			queueMessage(`⚠️ **Initiative Leap can't reach ${names[dependency]}** since ${formatTime(since)}. Nothing is updated until it is back.`);
	}, outageAfterMs);
	outages.set(dependency, { since, isLong: false, timer });
};

const endOutage = (dependency: Dependency) => {
	const outage = outages.get(dependency);
	clearTimeout(outage?.timer);
	outages.delete(dependency);
	if (outage?.isLong)
		queueMessage(`✅ **Initiative Leap can reach ${names[dependency]} again.** It could not from ${formatTime(outage.since)} to ${formatTime(Date.now())}.`);
};

const checkOutages = () => {
	const current = getOutages();
	for (const dependency of ["database", "discord"] as const) {
		if (current.includes(dependency) && !outages.has(dependency))
			startOutage(dependency);
		else if (!current.includes(dependency) && outages.has(dependency))
			endOutage(dependency);
	}
	void sendWaiting();
};

export const initAlerts = () => {
	onNewProblems((problems) => {
		newProblems.push(...problems);
		problemTimer ??= setTimeout(reportProblems, Math.max(gatherMs, lastSentAt + problemIntervalMs - Date.now()));
	});
	onStatusChange(checkOutages);
	checkOutages();
};

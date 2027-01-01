/* Keeps what went wrong for the admin page, so that it can also be found after a restart */
import type { AdminProblem } from "../contract.js";
import { createHash } from "node:crypto";
import { inspect } from "node:util";
import { getOutages, onStatusChange } from "../app/status.js";
import { collections } from "./database.js";

/** Something which went wrong at least once. Repeats are counted instead of saved again. */
export interface Problem extends Omit<AdminProblem, "firstAt" | "lastAt"> {
	firstAt: Date;
	/** The database removes a problem some time after this, see database.ts */
	lastAt: Date;
}

const saveDelayMs = 2000;
const maxMessageLength = 500;
const maxDetailLength = 4000;
// Until they can be saved, like during an outage of the database
const maxPending = 200;
const maxShown = 100;

// What was not saved yet, by key
const pending = new Map<string, Problem>();
let saveTimer: ReturnType<typeof setTimeout> | undefined;

// Problems which only differ in their numbers, like the ID of a channel, are the same one
const getKey = (source: Problem["source"], message: string) =>
	createHash("sha256").update(`${source} ${message.replace(/\d+/g, "#")}`).digest("hex").slice(0, 32);

const merge = (older: Problem | undefined, newer: Problem): Problem =>
	older ? { ...newer, count: older.count + newer.count, firstAt: older.firstAt } : newer;

type NewProblemsListener = (problems: Problem[]) => void;
const listeners: NewProblemsListener[] = [];

/** Run something when problems are saved which were not known yet */
export const onNewProblems = (listener: NewProblemsListener) => {
	listeners.push(listener);
};

const canSave = () => collections.problems !== undefined && !getOutages().includes("database");

const save = async () => {
	if (!canSave() || pending.size === 0)
		return;
	const problems = [...pending.values()];
	pending.clear();
	try {
		const result = await collections.problems?.bulkWrite(problems.map(({ key, count, firstAt, ...latest }) => ({
			updateOne: {
				filter: { key },
				update: { $set: latest, $inc: { count }, $setOnInsert: { firstAt } },
				upsert: true
			}
		})));
		const added = problems.filter((_problem, index) => result?.upsertedIds[index] !== undefined);
		if (added.length > 0)
			listeners.forEach(listener => listener(added));
	}
	catch {
		// Reporting this would add another problem which can't be saved. They are saved with the next one, or after the outage.
		problems.forEach(problem => pending.set(problem.key, pending.has(problem.key) ? merge(problem, pending.get(problem.key)!) : problem));
	}
};

/** Remember that something went wrong */
export const addProblem = (source: Problem["source"], text: string, detail: string) => {
	const message = text.slice(0, maxMessageLength);
	const key = getKey(source, message);
	if (!pending.has(key) && pending.size >= maxPending)
		return;
	const now = new Date();
	pending.set(key, merge(pending.get(key), { key, source, message, detail: detail.slice(0, maxDetailLength), count: 1, firstAt: now, lastAt: now }));
	saveTimer ??= setTimeout(() => {
		saveTimer = undefined;
		void save();
	}, saveDelayMs);
};

const describe = (value: unknown) => value instanceof Error ? value.stack ?? value.message : inspect(value);

/** Also remember every error and warning which is logged from now on */
export const watchLog = () => {
	/* eslint-disable no-console -- This replaces the methods which are allowed */
	for (const level of ["error", "warn"] as const) {
		const log = console[level].bind(console);
		console[level] = (...args: unknown[]) => {
			log(...args);
			const isText = (value: unknown) => typeof value === "string";
			const message = args.filter(isText).join(" ").replace(/\s+/g, " ").replace(/[\s:]+$/, "");
			addProblem("backend", message || "Unknown problem", args.filter(value => !isText(value)).map(describe).join("\n"));
		};
	}
	/* eslint-enable no-console */
	onStatusChange(() => void save());
};

/** What went wrong, with the latest first */
export const getProblems = async (): Promise<AdminProblem[]> => {
	const problems = new Map(pending);
	if (canSave()) {
		const saved = await collections.problems?.find({}, { projection: { _id: 0 }, sort: { lastAt: -1 }, limit: maxShown }).toArray().catch(() => []) ?? [];
		for (const problem of saved)
			problems.set(problem.key, problems.has(problem.key) ? merge(problem, problems.get(problem.key)!) : problem);
	}
	return [...problems.values()]
		.sort((a, b) => b.lastAt.getTime() - a.lastAt.getTime())
		.slice(0, maxShown)
		.map(problem => ({ ...problem, firstAt: problem.firstAt.getTime(), lastAt: problem.lastAt.getTime() }));
};

/** Forget a problem. It comes back when it happens again. */
export const removeProblem = async (key: string) => {
	pending.delete(key);
	await collections.problems?.deleteOne({ key });
};

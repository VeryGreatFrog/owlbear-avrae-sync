import type { Dependency } from "../contract.js";

// Short interruptions are normal, and nobody has to know about them
const graceMs = 10_000;

// Everything counts as unavailable until it connects for the first time
const outages = new Set<Dependency>(["database", "discord"]);
const timers = new Map<Dependency, ReturnType<typeof setTimeout>>();

type StatusListener = (outage?: Dependency) => void;
const listeners: StatusListener[] = [];

/** Everything that can't be reached now */
export const getOutages = () => [...outages];

/** What can't be reached now, or nothing when everything works */
export const getOutage = (): Dependency | undefined => getOutages()[0];

/** Run something when an outage starts or ends */
export const onStatusChange = (listener: StatusListener) => {
	listeners.push(listener);
};

const announce = () => {
	const outage = getOutage();
	console.info(outage === undefined ? "Status: everything is connected." : `Status: no connection to ${outage === "discord" ? "Discord" : "the database"}.`);
	listeners.forEach(listener => listener(outage));
};

/** Report whether something can be reached. It only counts as an outage when it takes a while. */
export const setWorking = (dependency: Dependency, isWorking: boolean) => {
	if (isWorking) {
		clearTimeout(timers.get(dependency));
		timers.delete(dependency);
		if (outages.delete(dependency))
			announce();
	}
	else if (!outages.has(dependency) && !timers.has(dependency)) {
		timers.set(dependency, setTimeout(() => {
			timers.delete(dependency);
			outages.add(dependency);
			announce();
		}, graceMs));
	}
};

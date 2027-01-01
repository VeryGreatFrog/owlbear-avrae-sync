import type { Feature } from "../../types";

type UseListener = (feature: Feature) => void;
const listeners: UseListener[] = [];

/** Run something when someone uses a feature */
export const onUse = (listener: UseListener) => {
	listeners.push(listener);
};

/** Say that a feature was just used, to count in how many rooms that happens */
export const noteUse = (feature: Feature) => {
	listeners.forEach(listener => listener(feature));
};

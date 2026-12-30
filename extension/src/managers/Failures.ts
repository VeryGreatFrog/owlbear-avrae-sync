import OBR from "@owlbear-rodeo/sdk";
import { reactive } from "vue";

// One cause can break many things at once, which is not worth a notification each
const notificationIntervalMs = 10_000;
let lastNotificationMs = 0;

/** What went wrong while the extension started, which only opening the room again can fix */
export const failures = reactive({
	/** The parts which did not start, in words for the user */
	parts: [] as string[]
});

type FailureListener = (message: string, error: unknown) => void;
const listeners: FailureListener[] = [];

/** Run something when anything goes wrong */
export const onFailure = (listener: FailureListener) => {
	listeners.push(listener);
};

const logFailure = (message: string, error: unknown) => {
	console.error(message, error);
	listeners.forEach(listener => listener(message, error));
};

/** Start a part of the extension. When that fails, the other parts still work. */
export const startPart = async (part: string, start: () => Promise<void> | void) => {
	try {
		await start();
	}
	catch (error) {
		logFailure(`Could not start this part: ${part}`, error);
		failures.parts.push(part);
	}
};

/** Tell the user that something they just did went wrong */
export const reportFailure = (error: unknown) => {
	logFailure("Something went wrong", error);
	if (Date.now() - lastNotificationMs < notificationIntervalMs)
		return;
	lastNotificationMs = Date.now();
	OBR.notification.show("Something went wrong in Initiative Leap, so that may not have worked. Try it again.", "ERROR")
		.catch(notificationError => console.error("Could not show a notification", notificationError));
};

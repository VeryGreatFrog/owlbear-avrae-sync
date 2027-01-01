import OBR from "@owlbear-rodeo/sdk";
import { isPlayerGM } from "../../helper";

import { noteUse } from "../room/Uses";
import nameLinks from "../tokens/NameLinks";
import { isCharacterToken } from "../tokens/Tokens";
import { highlightTokens, moveViewTo } from "./TokenHighlight";
import tokenManager from "./TokenManager";

/** Whether the view may be moved to a token. For players, this would show where hidden tokens and tokens in the fog are. */
const canShowTokens = async () => {
	if (!await isPlayerGM())
		return false;

	if (!await OBR.scene.isReady()) {
		await OBR.notification.show("Open a scene first.", "WARNING");
		return false;
	}
	return true;
};

/** Highlight the tokens of these combatants and move the view there. Returns whether there are any. */
const showTokens = async (shownNames: string[], allNames: string[]) => {
	const tokens = (await OBR.scene.items.getItems(isCharacterToken))
		.filter(token => shownNames.includes(nameLinks.findCombatantName(token, allNames) ?? ""));
	if (tokens.length === 0)
		return false;

	const sceneDpi = await OBR.scene.grid.getDpi();
	await Promise.all([
		highlightTokens(tokens, sceneDpi),
		moveViewTo(tokens, sceneDpi)
	]);
	noteUse("showTurn");
	return true;
};

/** Highlight a combatant, or everyone in a group, and move the view there. Only for the GM who asked for it. */
export const showCombatant = async (name: string) => {
	try {
		if (!await canShowTokens())
			return;

		const { combatants } = tokenManager;
		const names = Object.keys(combatants);
		const isGroup = combatants[name]?.groupSize !== undefined;
		const shownNames = names.filter(other => other === name || (isGroup && combatants[other]?.group === name));
		if (!await showTokens(shownNames, names))
			await OBR.notification.show(`No token matches ${name}. You can link one under Name Links.`, "WARNING");
	}
	catch (error) {
		console.error("Could not show the combatant", error);
		await OBR.notification.show(`Could not show ${name}.`, "ERROR");
	}
};

/** Highlight whose turn it is and move the view there, only for the GM who asked for it */
export const showCurrentTurn = async () => {
	try {
		if (!await canShowTokens())
			return;

		const combatants = await tokenManager.fetchCombatants();
		const names = Object.keys(combatants);
		const currentNames = names.filter(name => combatants[name]?.isCurrentTurn !== undefined);
		if (currentNames.length === 0) {
			const message = names.length === 0
				? "There is no active combat in this channel."
				: "It is nobody's turn yet.";
			await OBR.notification.show(message, "INFO");
			return;
		}

		if (!await showTokens(currentNames, names)) {
			// The group is enough when Avrae shows it as one line
			const shownNames = currentNames.filter(name => !combatants[name]?.isHidden);
			await OBR.notification.show(`It is ${shownNames.join(", ")}'s turn, but no matching token was found.`, "WARNING");
		}
	}
	catch (error) {
		console.error("Could not show the current turn", error);
		await OBR.notification.show("Could not show whose turn it is.", "ERROR");
	}
};

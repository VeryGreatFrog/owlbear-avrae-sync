/*
 * The combatants whose death was not drawn yet, as their token was selected or nobody had the room open.
 * Avrae often removes them before their token can be drawn.
 */
import OBR from "@owlbear-rodeo/sdk";
import { buildDeadMarker } from "../markers/HealthMarkers";
import { getDeadCombatant } from "../markers/Markers";
import nameLinks from "../tokens/NameLinks";
import { isCharacterToken } from "../tokens/Tokens";

/** The names of these combatants, by the item ID of their token */
export const missedDeaths = new Map<string, string>();

/** Remember the tokens of combatants which died and left the combat while nobody had the room open, so that they still get a skull */
export const findMissedDeaths = async (deadNames: string[], combatantNames: string[]) => {
	if (deadNames.length === 0)
		return;

	for (const item of await OBR.scene.items.getItems(isCharacterToken)) {
		const name = nameLinks.findCombatantName(item, [...combatantNames, ...deadNames]);
		if (name !== undefined && deadNames.includes(name))
			missedDeaths.set(item.id, name);
	}
};

/** Put a skull on these tokens, for when the combat ended before that could be done */
export const drawMissedDeaths = async () => {
	if (missedDeaths.size === 0)
		return;

	const markers = await OBR.scene.items.getItems(item => getDeadCombatant(item) !== undefined);
	const items = (await OBR.scene.items.getItems(isCharacterToken))
		.filter(({ id }) => missedDeaths.has(id) && !markers.some(marker => marker.attachedTo === id));
	const sceneDpi = await OBR.scene.grid.getDpi();
	const toAdd = await Promise.all(items.map(async item =>
		buildDeadMarker(item, await OBR.scene.items.getItemBounds([item.id]), missedDeaths.get(item.id) ?? "", sceneDpi)));
	missedDeaths.clear();
	if (toAdd.length > 0)
		await OBR.scene.items.addItems(toAdd.flat());
};

import type { CombatantData } from "../../types";
import { computed } from "vue";

import tokenManager from "../combat/TokenManager";
import { isDead } from "../markers/HealthMarkers";
import nameLinks from "./NameLinks";

/** The combatants which have a token in the open scene */
export const matchedNames = computed(() => {
	const { tokenNames, tokenLabels, combatants } = tokenManager;
	const names = Object.keys(combatants);
	return new Set([...tokenNames].map(([id, tokenName]) => nameLinks.findMatch(tokenName, tokenLabels.get(id) ?? "", names)));
});

/** Whether it is normal that a combatant has no token */
const canDoWithout = ({ hpStatus, hp, maxHp, groupSize, isHidden }: CombatantData) =>
	// The token of a dead creature is often removed
	isDead(hpStatus) || (Boolean(maxHp) && (hp ?? 0) <= 0)
	// Avrae shows the group as one line, so it is unknown who is still in it
	|| groupSize !== undefined || Boolean(isHidden);

/** The combatants which should have a token in the open scene, but do not. Only show these to the GM. */
export const missingNames = computed(() => {
	if (!tokenManager.isSceneLoaded)
		return new Set<string>();
	return new Set(Object.values(tokenManager.combatants)
		.filter(combatant => !matchedNames.value.has(combatant.name) && !canDoWithout(combatant))
		.map(({ name }) => name));
});

/* What players see of the health of monsters, which the GM chooses for the whole room */
import type { CombatantData } from "../../types";
import type { HealthDisplay } from "../ChannelConnection";
import room from "../ChannelConnection";

/** How the health of a combatant is shown to players. That of player characters is never hidden. */
export const getHealthDisplay = ({ isPlayer }: CombatantData): HealthDisplay => isPlayer === true ? "words" : room.monsterHealth;

/*
 * Decides what to show on a token for the effects of a combatant.
 * The conditions are in public/conditions. The icons in public/effects are from https://game-icons.net,
 * which has to be credited: when adding one from another author, also add them to public/help.html.
 */
import type { EffectDisplay } from "../room/RoomSettings";

/** What the names of effects can be, by the icon they get. Everything is lowercase, without punctuation. */
const conditionNames: Record<string, string[]> = {
	blessed: ["blessed"],
	blinded: ["blinded", "blindness"],
	charmed: ["charmed"],
	deafened: ["deafened", "deafness"],
	dodge: ["dodge", "dodging"],
	frightened: ["frightened"],
	grappled: ["grappled"],
	hasted: ["hasted"],
	incapacitated: ["incapacitated"],
	invisible: ["invisible"],
	paralyzed: ["paralyzed", "paralysed"],
	petrified: ["petrified"],
	poisoned: ["poisoned"],
	prone: ["prone"],
	restrained: ["restrained"],
	slowed: ["slowed"],
	stunned: ["stunned"],
	unconscious: ["unconscious"]
};

/** Spells and other effects which are shown with the icon of a condition */
const conditionEffects: Record<string, string[]> = {
	blessed: ["bless"],
	blinded: ["blind", "color spray"],
	charmed: ["charm", "charm person", "charm monster", "dominate person", "dominate monster", "dominate beast", "hypnotic pattern", "suggestion", "mass suggestion"],
	deafened: ["deaf"],
	dodge: ["patient defense"],
	frightened: ["fear", "cause fear", "phantasmal killer", "wrathful smite", "frightful presence"],
	grappled: ["grapple"],
	hasted: ["haste"],
	incapacitated: ["hypnotic pattern"],
	invisible: ["invisibility", "greater invisibility"],
	paralyzed: ["hold person", "hold monster"],
	petrified: ["flesh to stone"],
	poisoned: ["poison"],
	slowed: ["slow", "ray of frost"],
	stunned: ["stun", "stunning strike", "power word stun"]
};

const effectNames: Record<string, string[]> = {
	"absorb-elements": ["absorb elements"],
	"aid": ["aid"],
	"aura": ["aura of protection", "aura of vitality", "aura of life", "aura of purity", "aura of courage", "aura of devotion"],
	"bane": ["bane", "baned"],
	"banished": ["banishment", "banished"],
	"bardic-inspiration": ["bardic inspiration", "inspired", "inspiration"],
	"barkskin": ["barkskin", "bark skin"],
	"blade-ward": ["blade ward"],
	"bleeding": ["bleeding", "bleed"],
	"blur": ["blur", "blurred"],
	"burning": ["burning", "on fire", "ignited", "searing smite"],
	"concentration": ["concentration", "concentrating"],
	"confusion": ["confusion", "confused"],
	"curse": ["curse", "cursed", "bestow curse", "hexblades curse"],
	"death-ward": ["death ward"],
	"duel": ["compelled duel"],
	"enlarge": ["enlarge", "enlarged", "enlarge reduce", "reduce", "reduced", "giants might"],
	"exhaustion": ["exhaustion", "exhausted"],
	"faerie-fire": ["faerie fire", "fairy fire"],
	"fire-shield": ["fire shield"],
	"fly": ["fly", "flying"],
	"foresight": ["foresight"],
	"guidance": ["guidance", "guided"],
	"heat-metal": ["heat metal"],
	"help": ["help", "helped"],
	"heroism": ["heroism", "heroes feast"],
	"hex": ["hex", "hexed"],
	"hidden": ["hidden", "hiding", "hide", "pass without trace"],
	"holy-weapon": ["holy weapon", "sacred weapon", "divine favor", "divine favour", "crusaders mantle"],
	"hope": ["beacon of hope"],
	"hunters-mark": ["hunters mark", "hunter mark"],
	"ice-armor": ["armor of agathys", "armour of agathys"],
	"jump": ["jump"],
	"laughter": ["hideous laughter"],
	"levitate": ["levitate", "levitating", "levitation"],
	"lightning": ["call lightning", "witch bolt"],
	"mage-armor": ["mage armor", "mage armour"],
	"magic-weapon": ["magic weapon", "elemental weapon", "shadow blade", "flame blade", "shillelagh"],
	"mind": ["mind sliver", "synaptic static", "vicious mockery"],
	"mirror-image": ["mirror image", "mirror images"],
	"moonbeam": ["moonbeam"],
	"night-vision": ["darkvision"],
	"protection": ["protection from evil and good", "protection from good and evil", "protection from energy", "protection from poison", "resistance"],
	"rage": ["rage", "raging"],
	"reckless": ["reckless attack", "reckless"],
	"regeneration": ["regenerate", "regeneration", "regenerating"],
	"sanctuary": ["sanctuary"],
	"shield": ["shield"],
	"shield-of-faith": ["shield of faith"],
	"silence": ["silence", "silenced"],
	"sleep": ["sleep", "asleep", "sleeping"],
	"speed": ["longstrider", "expeditious retreat", "zephyr strike"],
	"spirit-guardians": ["spirit guardians", "spirit guardian"],
	"spiritual-weapon": ["spiritual weapon"],
	"stoneskin": ["stoneskin", "stone skin"],
	"surprised": ["surprised", "surprise"],
	"vines": ["entangle", "entangled", "ensnaring strike"],
	"warding-bond": ["warding bond"],
	"weakened": ["ray of enfeeblement", "weakened", "enfeebled"],
	"web": ["web", "webbed"],
	"wild-shape": ["wild shape", "wildshape", "polymorph", "polymorphed"]
};

// The paths of the icons for each name. A name can be in the lists more than once.
const iconsByName = new Map<string, string[]>();
// Names which are clear enough to also find them inside a longer name, like "Ray of Sickness: Poisoned"
const recognizableNames: string[] = [];

const addNames = (folder: string, names: Record<string, string[]>, isCondition = false) => {
	for (const [icon, aliases] of Object.entries(names)) {
		for (const alias of aliases) {
			iconsByName.set(alias, [...iconsByName.get(alias) ?? [], `/${folder}/${icon}.svg`]);
			// Other single words are too common: "Shield Master" is not Shield
			if (isCondition || alias.includes(" "))
				recognizableNames.push(alias);
		}
	}
};
addNames("conditions", conditionNames, true);
addNames("conditions", conditionEffects);
addNames("effects", effectNames);
// Find the longest names first, so that a shorter one inside it is not used as well
recognizableNames.sort((a, b) => b.length - a.length);

/** Lowercase words with single spaces, without punctuation */
const normalize = (text: string) => text
	.toLowerCase()
	.replace(/['’`]/g, "")
	.replace(/[^\p{L}\p{N}]+/gu, " ")
	.trim();

/** Leave out the level, duration and dice people add to a name, like "Bless 2nd level" or "Guidance 1d4" */
const withoutDetails = (name: string) => name
	.replace(/\b(?:at )?(?:\d+(?:st|nd|rd|th)? ?(?:level|lvl)|(?:level|lvl|lv) ?\d+)\b/g, " ")
	.replace(/\b(?:for )?\d+ ?(?:rounds?|rnds?|minutes?|mins?|hours?|hrs?)\b/g, " ")
	.replace(/\b\d*d\d+\b/g, " ")
	.replace(/ (?:\d+(?:st|nd|rd|th)?|x\d+)$/, "")
	.replace(/\s+/g, " ")
	.trim();

/** Split on the commas which are not inside brackets */
const splitEffects = (effects: string) => {
	const parts = [""];
	let depth = 0;
	for (const character of effects) {
		if ("([".includes(character))
			depth++;
		else if (")]".includes(character))
			depth = Math.max(0, depth - 1);

		if (character === "," && depth === 0)
			parts.push("");
		else
			parts[parts.length - 1] += character;
	}
	return parts.map(part => part.trim()).filter(part => part !== "");
};

const findIcons = (name: string) => {
	const icons: string[] = [];
	// "Bless (Cleric)", "Hex: Strength" and "Hex - Strength" are the same effect as the name on its own
	const base = name.replace(/\([^)]*(?:\)|$)/g, " ");
	for (const part of [base, ...base.split(/:|\s[-–—]\s/)])
		icons.push(...iconsByName.get(withoutDetails(normalize(part))) ?? []);

	let words = ` ${normalize(name)} `;
	for (const known of recognizableNames) {
		if (words.includes(` ${known} `)) {
			icons.push(...iconsByName.get(known) ?? []);
			words = words.replaceAll(` ${known} `, " | ");
		}
	}
	return [...new Set(icons)];
};

const smallWords = new Set(["a", "an", "and", "at", "by", "for", "from", "in", "of", "on", "the", "to", "with"]);

/** The first letters of the first two words, or of the only word */
const getLetters = (name: string) => {
	const allWords = name.split(" ");
	const mainWords = allWords.filter(word => !smallWords.has(word));
	const words = mainWords.length > 0 ? mainWords : allWords;
	const letters = words.length > 1 ? words.slice(0, 2).map(word => [...word][0]) : [...words[0] ?? ""].slice(0, 2);
	return letters.join("").toUpperCase();
};

// How many rounds are in the units Avrae shows a duration in, and how they are shortened
const timeUnits: Record<string, { rounds: number; short: string }> = {
	round: { rounds: 1, short: "" },
	minute: { rounds: 10, short: "m" },
	hour: { rounds: 600, short: "h" },
	day: { rounds: 14_400, short: "d" },
	week: { rounds: 100_800, short: "w" },
	month: { rounds: 438_000, short: "mo" },
	year: { rounds: 5_256_000, short: "y" }
};
// Above this, the number gets too wide for an icon
const maxShownRounds = 99;

/** Read how long an effect lasts, like "[10 rounds]", "[1.5 minutes]" or "[until end of turn]". Without a duration, it lasts forever. */
const parseDuration = (effect: string) => {
	// It ends the next time Avrae counts down
	if (/\[until (?:start|end) of /i.test(effect))
		return { rounds: 1, timeLeft: "1" };

	const [, amount, unitName = ""] = effect.match(/\[(\d+(?:\.\d+)?) (round|minute|hour|day|week|month|year)s?\]/i) ?? [];
	const unit = timeUnits[unitName.toLowerCase()];
	if (amount === undefined || unit === undefined)
		return { rounds: Infinity };
	const rounds = Math.round(Number(amount) * unit.rounds);
	// Round down, to not promise more time than there is
	return { rounds, timeLeft: rounds <= maxShownRounds ? `${rounds}` : `${Math.floor(Number(amount))}${unit.short}` };
};

/** One icon or badge on a token */
export interface EffectMarker {
	name: string;
	/** Everything it stands for, as Avrae shows it */
	effects: string[];
	/** The path of the icon in the public folder */
	icon?: string;
	/** Shown when there is no icon for the effect */
	letters?: string;
	/** The number of rounds left, or something like "10m" or "8h" when that is a lot. Not set when Avrae shows no duration. */
	timeLeft?: string;
	/** How long it lasts in rounds, which is infinite when Avrae shows no duration */
	rounds: number;
}

// Avrae puts the notes of a combatant after its effects. A longer text is most likely a note, not the name of an effect.
const maxNameWords = 5;
const maxNameLength = 40;

/** Get what to show for the effects of a combatant, as they are written in the initiative message */
export const getEffectMarkers = (effects: string): EffectMarker[] => {
	// Effects with the same icon or name are only shown once
	const markers = new Map<string, EffectMarker>();
	const addMarker = (key: string, marker: EffectMarker) => {
		// The icon stays until the last of them ends
		const known = markers.get(key);
		if (known === undefined)
			markers.set(key, marker);
		else
			markers.set(key, { ...known, ...marker.rounds > known.rounds ? { rounds: marker.rounds, timeLeft: marker.timeLeft } : {}, effects: [...known.effects, ...marker.effects] });
	};

	for (const effect of splitEffects(effects)) {
		// Avrae puts the duration in square brackets
		const name = effect.replace(/\[[^\]]*(?:\]|$)/g, " ").replace(/\s+/g, " ").trim();
		if (/^ac \d+$/i.test(name))
			continue;

		const duration = parseDuration(effect);
		const icons = findIcons(name);
		for (const icon of icons)
			addMarker(icon, { name, effects: [effect], icon, ...duration });
		if (icons.length > 0)
			continue;

		const plainName = normalize(name.replace(/\([^)]*(?:\)|$)/g, " ")) || normalize(name);
		const isName = /\p{L}/u.test(plainName) && plainName.length <= maxNameLength && plainName.split(" ").length <= maxNameWords;
		if (isName)
			addMarker(plainName, { name, effects: [effect], letters: getLetters(plainName), ...duration });
	}
	return [...markers.values()];
};

// With "shortest", there are at most this many icons on a token
const maxShortest = 3;

// The icons for the conditions in the rules of D&D. Others in that folder, like Blessed and Hasted, are spells.
const conditionIcons = new Set([
	...["blinded", "charmed", "deafened", "frightened", "grappled", "incapacitated", "invisible", "paralyzed", "petrified", "poisoned", "prone", "restrained", "stunned", "unconscious"].map(name => `/conditions/${name}.svg`),
	"/effects/exhaustion.svg"
]);

/** Conditions first, and then what ends first. What is permanent, like a class feature, comes last. */
const compareImportance = (a: EffectMarker, b: EffectMarker) => {
	const [isConditionA, isConditionB] = [a, b].map(({ icon }) => icon !== undefined && conditionIcons.has(icon));
	if (isConditionA !== isConditionB)
		return isConditionA ? -1 : 1;
	// Two permanent ones would give NaN
	return a.rounds === b.rounds ? 0 : a.rounds - b.rounds;
};

/** Split the effects in those which are drawn on the token, in that order, and those which are only in its menu */
export const chooseEffects = (markers: EffectMarker[], display: EffectDisplay, room: number) => {
	if (display === "none")
		return { shown: [], hidden: markers };

	const allowed = display === "all" ? markers : markers.filter(({ icon }) => icon !== undefined);
	const shown = display === "shortest"
		// Equally important ones stay in the order of Avrae
		? [...allowed].sort(compareImportance).slice(0, Math.min(maxShortest, room))
		: allowed.slice(0, room);
	return { shown, hidden: markers.filter(marker => !shown.includes(marker)) };
};

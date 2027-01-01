/* The effects of the selected token, which Owlbear shows inside the menu of that token. See managers/markers/EffectMenu.ts. */
import type { Item, Theme } from "@owlbear-rodeo/sdk";
import type { ShownEffect } from "../managers/markers/Markers";
import OBR from "@owlbear-rodeo/sdk";
import { capitalizeFirstLetter } from "../helper";
import { getShownEffect } from "../managers/markers/Markers";

const list = document.querySelector("#effects")!;

const buildIcon = ({ icon, letters }: ShownEffect) => {
	if (icon !== undefined) {
		const image = document.createElement("img");
		image.className = "icon";
		image.src = icon;
		image.alt = "";
		return image;
	}
	const badge = document.createElement("span");
	badge.className = "icon letters";
	badge.textContent = letters ?? "";
	return badge;
};

/** The name of an effect, with the duration Avrae puts behind it in square brackets below it */
const buildText = (effect: string) => {
	const text = document.createElement("div");
	text.textContent = capitalizeFirstLetter(effect.replace(/\s*\[[^\]]*(?:\]|$)/g, ""));
	const duration = effect.match(/\[([^\]]+)/)?.[1];
	if (duration !== undefined) {
		const time = document.createElement("div");
		time.className = "time";
		// Avrae writes "10.0 minutes"
		time.textContent = capitalizeFirstLetter(duration.replace(/\.0 /, " "));
		text.append(time);
	}
	return text;
};

const buildRow = (shown: ShownEffect) => {
	const row = document.createElement("li");
	const texts = document.createElement("div");
	// Effects which share an icon are in the same row
	texts.append(...shown.effects.map(buildText));
	row.append(buildIcon(shown), texts);
	return row;
};

const show = async (items: Item[]) => {
	const [tokenId] = await OBR.player.getSelection() ?? [];
	const effects = items
		.filter(({ attachedTo }) => tokenId !== undefined && attachedTo === tokenId)
		.map(getShownEffect)
		.filter(effect => effect !== undefined)
		.sort((a, b) => a.index - b.index);
	list.replaceChildren(...effects.map(buildRow));
};

const applyTheme = ({ text }: Theme) => {
	document.body.style.color = text.primary;
};

OBR.onReady(async () => {
	OBR.theme.onChange(applyTheme);
	OBR.scene.items.onChange(items => void show(items));
	applyTheme(await OBR.theme.getTheme());
	await show(await OBR.scene.items.getItems());
});

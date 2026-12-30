// The ID of the bot, which is only used while the server can't tell which one it runs
const defaultBotId = "1300115911738392606";

const showInvite = (botId) => {
	const link = document.createElement("a");
	link.href = `https://discord.com/oauth2/authorize?client_id=${botId}`;
	link.textContent = "Invite the bot to your Discord server";
	document.querySelector("#invite").replaceChildren(link, ".");
};

/** Show the invite link and the command that adds !start for the bot of this server. Without them, the page tells how to get the command from the bot. */
const showBot = async () => {
	try {
		const response = await fetch("/api/bot");
		if (!response.ok)
			return;
		const { id, startAlias } = await response.json();
		showInvite(id);
		const alias = document.querySelector("#alias");
		alias.querySelector("code").textContent = startAlias;
		alias.hidden = false;
		document.querySelector("#alias-steps").hidden = true;
	}
	catch (error) {
		console.error("Could not get the command that adds !start", error);
	}
};

showInvite(defaultBotId);
void showBot();

// The manifest is hosted next to help.html, so its address is always right for the current domain
const address = document.querySelector("#manifest");
address.textContent = new URL("manifest.json", window.location.href).href;

/** Add a Copy button to a block with something to paste elsewhere */
const addCopyButton = (code) => {
	const button = document.createElement("button");
	button.type = "button";
	button.textContent = "Copy";
	button.addEventListener("click", async () => {
		try {
			await navigator.clipboard.writeText(code.textContent);
			button.textContent = "Copied";
			setTimeout(() => button.textContent = "Copy", 2000);
		}
		catch {
			// Without access to the clipboard, select the text so it can be copied by hand
			window.getSelection().selectAllChildren(code);
		}
	});
	code.closest(".code").append(button);
};

document.querySelectorAll(".code code").forEach((code) => {
	// The example of Avrae's message is only there to read
	if (!code.textContent.includes("\n"))
		addCopyButton(code);
});

const nav = document.querySelector("nav");
const contents = nav.querySelector("details");
const currentLabel = document.querySelector("#current");
const isWide = window.matchMedia("(min-width: 64rem)");

/** The headings which are in the contents, in the order of the page. `parent` is the link of the section around a subsection. */
const entries = [];

/** Add the subsections to the contents, so that they always match the headings */
const fillContents = () => {
	let section;
	let sectionNumber = 0;
	let subsections;
	document.querySelectorAll("main h2[id], main h3[id]").forEach((heading) => {
		if (heading.tagName === "H2") {
			const link = nav.querySelector(`a[href="#${heading.id}"]`);
			section = { heading, link, number: `${++sectionNumber}.` };
			subsections = undefined;
			entries.push(section);
			return;
		}
		if (!subsections) {
			subsections = document.createElement("ul");
			section.link.after(subsections);
		}
		const link = document.createElement("a");
		link.href = `#${heading.id}`;
		link.textContent = heading.textContent;
		const item = document.createElement("li");
		item.append(link);
		subsections.append(item);
		entries.push({ heading, link, parent: section.link, number: `${sectionNumber}.${subsections.children.length}` });
	});
};

/** The last heading which was scrolled to the top. The last sections are too short to get there, so they count sooner near the end of the page. */
const findCurrent = () => {
	const { scrollHeight, clientHeight } = document.documentElement;
	const remaining = Math.max(0, scrollHeight - clientHeight - window.scrollY);
	if (window.scrollY > 0 && remaining < 2) {
		// Several sections can be on the screen here, so prefer the one which was chosen in the contents
		const chosen = entries.find(({ heading }) => `#${heading.id}` === window.location.hash);
		if (chosen && chosen.heading.getBoundingClientRect().top >= 0)
			return chosen;
	}
	// A bit below where a heading ends up after a click in the contents
	const line = 100;
	// Over the last part of the page, the line moves to the bottom of the screen
	const endLength = 300;
	const end = window.scrollY > 0 ? Math.max(0, 1 - remaining / endLength) : 0;
	return entries.findLast(({ heading }) => heading.getBoundingClientRect().top <= line + (clientHeight - line) * end);
};

let current;
/** Mark in the contents what is on the screen now */
const showCurrent = () => {
	const next = findCurrent();
	if (next === current)
		return;
	current?.link.removeAttribute("aria-current");
	current?.parent?.classList.remove("parent");
	current = next;
	current?.link.setAttribute("aria-current", "true");
	current?.parent?.classList.add("parent");
	currentLabel.textContent = current ? `${current.number} ${current.heading.textContent}` : "";
	scrollContents();
};

/** Keep the marked link visible when the contents don't fit on the screen, without scrolling the page itself */
const scrollContents = () => {
	const list = isWide.matches ? nav : nav.querySelector(".contents");
	if (!current) {
		list.scrollTop = 0;
		return;
	}
	const margin = 48;
	const box = list.getBoundingClientRect();
	const { top, bottom } = current.link.getBoundingClientRect();
	if (top < box.top + margin)
		list.scrollTop -= box.top + margin - top;
	else if (bottom > box.bottom - margin)
		list.scrollTop += bottom - box.bottom + margin;
};

/** Beside the text the contents are always open, above it only when someone opens them */
const updateLayout = () => {
	contents.open = isWide.matches;
	showCurrent();
};

fillContents();
updateLayout();
isWide.addEventListener("change", updateLayout);
window.addEventListener("scroll", showCurrent, { passive: true });
window.addEventListener("resize", showCurrent);
// Near the end of the page, choosing another section may not scroll
window.addEventListener("hashchange", showCurrent);
// Images which load late can move the headings
window.addEventListener("load", showCurrent);
contents.addEventListener("toggle", scrollContents);
contents.addEventListener("click", (event) => {
	if (!isWide.matches && event.target.closest("a"))
		contents.open = false;
});

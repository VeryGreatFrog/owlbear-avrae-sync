// The Discord invite link of the bot. While this is empty, the page tells people to ask for the link instead.
const botInviteUrl = "https://discord.com/oauth2/authorize?client_id=1300115911738392606";

if (botInviteUrl !== "") {
	const link = document.createElement("a");
	link.href = botInviteUrl;
	link.textContent = "Invite the bot to your Discord server";
	document.querySelector("#invite").replaceChildren(link, ".");
}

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

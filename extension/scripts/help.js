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

const copyButton = document.querySelector("#copy");
copyButton.hidden = false;
copyButton.addEventListener("click", async () => {
	try {
		await navigator.clipboard.writeText(address.textContent);
		copyButton.textContent = "Copied";
		setTimeout(() => copyButton.textContent = "Copy", 2000);
	}
	catch {
		// Without access to the clipboard, select the address so it can be copied by hand
		window.getSelection().selectAllChildren(address);
	}
});

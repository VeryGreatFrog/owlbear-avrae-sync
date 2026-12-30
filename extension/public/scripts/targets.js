// Shown when the browser does not let the extension copy by itself, see src/managers/tokens/CopyTargets.ts
const params = new URLSearchParams(window.location.hash.slice(1));
const text = document.querySelector("#text");
const note = document.querySelector("#note");
const copyButton = document.querySelector("#copy");

text.value = params.get("text") ?? "";
note.textContent = params.get("note") ?? "";
note.hidden = note.textContent === "";
// Already selected, so Ctrl+C works as well
text.focus();
text.select();

copyButton.addEventListener("click", async () => {
	let isCopied;
	try {
		await navigator.clipboard.writeText(text.value);
		isCopied = true;
	}
	catch {
		// Older, but also works where the page around this one does not allow access to the clipboard
		text.focus();
		text.select();
		isCopied = document.execCommand("copy");
	}
	copyButton.textContent = isCopied ? "Copied" : "Press Ctrl+C to copy";
	if (!isCopied) {
		text.focus();
		text.select();
	}
});

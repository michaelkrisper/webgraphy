// The curtain over the page while a file is dragged over it.

import { el } from "./dom.js";

const curtain = el(
	"div",
	{ class: "drop-hint", hidden: true },
	"Drop to import",
);

/** @param {boolean} visible */
export function dropHint(visible) {
	if (!curtain.isConnected) document.body.append(curtain);
	curtain.hidden = !visible;
}

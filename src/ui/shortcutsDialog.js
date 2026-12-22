import { openDialog } from "./dialog.js";
import { shortcutSections } from "./shortcutList.js";

export const openShortcuts = () =>
	openDialog(() => ({
		title: "Keyboard shortcuts",
		body: shortcutSections(),
	}));

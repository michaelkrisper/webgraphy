// The page: puts its parts together, loads the saved workspace and listens
// for the keys that are not the chart's.

import { flushPendingSaves, graphStore } from "../store/graphStore.js";
import {
	hasKey,
	isEditableTarget,
	overlayOwnsKeyboard,
	SHORTCUTS,
} from "../utils/shortcuts.js";
import { openShortcuts } from "./dialogs.js";
import { el } from "./dom.js";
import { saveSession } from "./exports.js";
import { acceptFiles, openFiles } from "./imports.js";
import { plot } from "./plot.js";
import { collapsedMenu, sidebar } from "./sidebar.js";
import { toaster } from "./toaster.js";
import { flush, onViewFailure } from "./view.js";
import "./chart.js";

export async function start() {
	document
		.getElementById("root")
		?.append(el("div", { class: "app-container" }, plot, sidebar), collapsedMenu);
	document.body.append(toaster);
	acceptFiles();
	addEventListener("keydown", onKeyDown);
	// Writing takes a moment, which "beforeunload" does not always leave.
	document.addEventListener("visibilitychange", () => {
		if (document.hidden) void flushPendingSaves();
	});
	addEventListener("beforeunload", () => void flushPendingSaves());

	// Saved state that cannot be shown would fail again after every reload, so
	// until it is on screen a failure offers to delete it.
	onViewFailure(showErrorPage);
	try {
		await graphStore.getState().loadPersistedState();
		flush();
		onViewFailure(reportError);
	} catch (error) {
		await showErrorPage(error);
	}
}

/** @param {unknown} error */
async function showErrorPage(error) {
	(await import("./errorPage.js")).showErrorPage(error);
}

/** @param {KeyboardEvent} event */
function onKeyDown(event) {
	const { key, shiftKey, altKey, defaultPrevented } = event;
	const ctrl = event.ctrlKey || event.metaKey;
	const typing = isEditableTarget(event.target);
	if (defaultPrevented || altKey) return;

	if (ctrl && (hasKey(SHORTCUTS.undo, key) || hasKey(SHORTCUTS.redo, key))) {
		// Form fields undo their own text. A popover does not stand in the way:
		// what is picked in one applies at once and can be taken back at once.
		if (typing) return;
		event.preventDefault();
		const { undo, redo } = graphStore.getState();
		if (shiftKey || hasKey(SHORTCUTS.redo, key)) redo();
		else undo();
		return;
	}

	const free = !typing && !overlayOwnsKeyboard();
	const save = hasKey(SHORTCUTS.saveSession, key);
	if (ctrl && !shiftKey && (save || hasKey(SHORTCUTS.openFile, key))) {
		// The browser's own "save page" and "open file" are never meant here.
		event.preventDefault();
		if (free && !event.repeat) void (save ? saveSession() : openFiles());
		return;
	}
	if (!ctrl && free && hasKey(SHORTCUTS.showShortcuts, key)) {
		event.preventDefault();
		void openShortcuts();
	}
}

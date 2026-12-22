// The keyboard bindings for reading, from the same table the handlers use.

import {
	formatShortcutKeys,
	SHORTCUT_GROUPS,
	SHORTCUTS,
} from "../utils/shortcuts.js";
import { el } from "./dom.js";

/** @import { Child } from "./dom.js" */
/** @import { Shortcut } from "../utils/shortcuts.js" */

/**
 * A binding as keys, e.g. Ctrl + Z or ← / →.
 * @param {Shortcut} shortcut
 */
export const keys = (shortcut) => [
	shortcut.ctrl && [el("kbd", null, "Ctrl"), " + "],
	shortcut.shift && [el("kbd", null, "Shift"), " + "],
	shortcut.alt && [el("kbd", null, "Alt"), " + "],
	formatShortcutKeys(shortcut).map((key, i) => [
		i > 0 && " / ",
		el("kbd", null, key),
	]),
];

/**
 * @param {string} title
 * @param {readonly Child[]} entries
 */
export const helpSection = (title, entries) =>
	el(
		"div",
		{ class: "help-section" },
		el("div", { class: "help-section-title" }, title),
		el(
			"ul",
			{ class: "help-section-list" },
			entries.map((entry) => el("li", null, entry)),
		),
	);

export const shortcutSections = (titlePrefix = "") =>
	SHORTCUT_GROUPS.map((group) =>
		helpSection(
			titlePrefix + group.title,
			group.ids.map((id) => [
				keys(SHORTCUTS[id]),
				`: ${SHORTCUTS[id].description}`,
			]),
		),
	);

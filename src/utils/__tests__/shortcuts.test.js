import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
	anyKeyPressed,
	formatShortcutKeys,
	hasKey,
	SHORTCUT_GROUPS,
	SHORTCUTS,
	shortcutHint,
} from "../shortcuts.js";

describe("SHORTCUTS", () => {
	it("lists every binding in exactly one help group", () => {
		const listed = SHORTCUT_GROUPS.flatMap((g) => g.ids);
		assert.deepEqual([...listed].sort(), Object.keys(SHORTCUTS).sort());
	});

	it("gives every binding at least one key and a description", () => {
		for (const s of Object.values(SHORTCUTS)) {
			assert.ok(s.keys.length > 0);
			assert.notEqual(s.description, "");
		}
	});
});

describe("hasKey / anyKeyPressed", () => {
	it("matches exact KeyboardEvent.key values", () => {
		assert.equal(hasKey(SHORTCUTS.zoomIn, "="), true);
		assert.equal(hasKey(SHORTCUTS.zoomIn, "-"), false);
		assert.equal(hasKey(SHORTCUTS.showShortcuts, "?"), true);
	});

	it("reports whether any of a shortcut's keys is held", () => {
		assert.equal(anyKeyPressed(SHORTCUTS.panX, new Set(["ArrowRight"])), true);
		assert.equal(anyKeyPressed(SHORTCUTS.panX, new Set(["ArrowUp"])), false);
	});
});

describe("formatShortcutKeys", () => {
	it("shows arrows as glyphs and merges letter case variants", () => {
		assert.deepEqual(formatShortcutKeys(SHORTCUTS.panX), ["←", "→"]);
		assert.deepEqual(formatShortcutKeys(SHORTCUTS.copyTooltip), ["C"]);
		assert.deepEqual(formatShortcutKeys(SHORTCUTS.closeDialog), ["Esc"]);
		assert.deepEqual(formatShortcutKeys(SHORTCUTS.axisRename), ["Enter"]);
	});
});

describe("shortcutHint", () => {
	it("prefixes modifiers to the first key", () => {
		assert.equal(shortcutHint(SHORTCUTS.fitAll), "Home");
		assert.equal(shortcutHint(SHORTCUTS.stackedFit), "Shift+Home");
		assert.equal(shortcutHint(SHORTCUTS.undo), "Ctrl+Z");
		assert.equal(shortcutHint(SHORTCUTS.saveSession), "Ctrl+S");
		assert.equal(shortcutHint(SHORTCUTS.openFile), "Ctrl+O");
		assert.equal(shortcutHint(SHORTCUTS.viewBack), "Alt+←");
	});
});

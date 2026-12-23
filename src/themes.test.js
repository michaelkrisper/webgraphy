import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { COLOR_PALETTE, THEME_CYCLE, THEMES } from "./themes.js";

describe("COLOR_PALETTE configuration", () => {
	it("should have expected length", () => {
		assert.equal(COLOR_PALETTE.length, 6);
	});

	it("should contain valid hex color strings", () => {
		for (const color of COLOR_PALETTE) {
			assert.equal(typeof color, "string");
			assert.match(color, /^#[0-9a-fA-F]{6}$/);
		}
	});

	it("should not contain duplicate colors", () => {
		assert.equal(new Set(COLOR_PALETTE).size, COLOR_PALETTE.length);
	});
});

describe("THEMES configuration", () => {
	it("should have all themes from THEMES included in THEME_CYCLE", () => {
		const themeKeys = Object.keys(THEMES);

		// Ensure THEME_CYCLE contains all keys from THEMES
		assert.deepEqual([...THEME_CYCLE].sort(), themeKeys.sort());
	});

	it("should have consistent structure across all themes", () => {
		const referenceTheme = THEMES.light;
		const expectedKeys = Object.keys(referenceTheme).sort();

		for (const themeName of THEME_CYCLE) {
			const theme = THEMES[themeName];
			const actualKeys = Object.keys(theme).sort();

			// Verify exact same properties
			assert.deepEqual(actualKeys, expectedKeys);

			// Verify all properties are strings
			for (const key of actualKeys) {
				const propValue = theme[key];
				assert.equal(typeof propValue, "string");
				// Additionally verify it's not empty, as per initial analysis thoughts, though just type is ok.
				assert.notEqual(propValue, "");
			}
		}
	});
});

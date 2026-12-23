import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { THEME_COLOR_SCHEME, THEMES, themeChromeColor } from "../themes.js";
import { hexToRgb } from "../utils/colors.js";

/**
 * The first paint happens before any script runs, so index.html and the PWA
 * manifest hard-code the chrome colours ui/theme.js sets later. These tests
 * keep the copies in step with src/themes.ts.
 */

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

const metaContent = (html, attrs) =>
	new RegExp(`<meta name="theme-color" ${attrs} content="([^"]+)"`).exec(
		html,
	)?.[1];

describe("theme chrome colours", () => {
	const html = read("../../index.html");
	const manifest = JSON.parse(read("../../public/manifest.webmanifest"));

	it("index.html carries the light and dark chrome colours", () => {
		assert.equal(
			metaContent(html, 'media="\\(prefers-color-scheme: light\\)"'),
			themeChromeColor("light"),
		);
		assert.equal(
			metaContent(html, 'media="\\(prefers-color-scheme: dark\\)"'),
			themeChromeColor("dark"),
		);
		assert.ok(html.includes('<meta name="color-scheme" content="light dark">'));
	});

	it("the manifest matches the light theme", () => {
		assert.equal(manifest.theme_color, themeChromeColor("light"));
		assert.equal(manifest.background_color, THEMES.light.plotBg);
	});

	for (const name of Object.keys(THEMES))
		it(`${name}: the native colour scheme matches the theme's surfaces`, () => {
			// Native controls drawn in the wrong scheme (a white select on Matrix)
			// are what color-scheme is there to prevent.
			const { r, g, b } = hexToRgb(THEMES[name].bg);
			const light = (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.5;
			assert.equal(THEME_COLOR_SCHEME[name], light ? "light" : "dark");
		});
});

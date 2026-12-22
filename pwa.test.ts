import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cachePolicy } from "./pwa.ts";

// Pins what the service worker precaches against the file names the build
// emits, so a config change cannot silently put every theme's fonts (or the
// .woff copies) back on the cold-start download.

/** The light/dark themes' font set: the only one worth precaching. */
const DEFAULT_SET = "plex";

/** An emitted asset path, with a Vite-style content hash. */
const asset = (name: string) =>
	`assets/${name.replace(/(\.[a-z0-9]+)$/, "-Ab_C-d9Z$1")}`;

const fontsTs = readFileSync("src/fonts.ts", "utf8");

/** Every src/fonts-<set>.css with the woff2 files it references. */
const fontSets = readdirSync("src")
	.filter((f) => /^fonts-[a-z]+\.css$/.test(f))
	.map((file) => {
		const css = readFileSync(`src/${file}`, "utf8");
		const woff2 = [...css.matchAll(/url\("[^"]*\/([^/"]+\.woff2)"\)/g)].map(
			(m) => m[1],
		);
		return { set: file.slice("fonts-".length, -".css".length), file, css, woff2 };
	});
const otherSets = fontSets.filter((s) => s.set !== DEFAULT_SET);

describe("service worker precache", () => {
	it("covers exactly the font sets fonts.ts loads", () => {
		const loaded = [...fontsTs.matchAll(/import\("\.\/fonts-([a-z]+)\.css"\)/g)]
			.map((m) => m[1])
			.sort();
		expect([...new Set(loaded)]).toEqual(fontSets.map((s) => s.set).sort());
		expect(loaded).toContain(DEFAULT_SET);
		for (const s of fontSets) expect(s.woff2.length).toBeGreaterThan(0);
	});

	it("precaches the app shell and the default themes' fonts", () => {
		for (const f of ["index.html", asset("index.js"), asset("index.css")])
			expect(cachePolicy(f), f).toBe("precache");
		const plex = fontSets.find((s) => s.set === DEFAULT_SET);
		for (const f of [plex?.file, ...(plex?.woff2 ?? [])])
			expect(cachePolicy(asset(f ?? "")), f).toBe("precache");
	});

	it("keeps the other themes' fonts from their first use on", () => {
		const files = otherSets.flatMap((s) => [s.file, ...s.woff2]);
		expect(files.length).toBeGreaterThan(0);
		for (const f of files) expect(cachePolicy(asset(f)), f).toBe("on-use");
	});

	it("ships woff2 only", () => {
		// @fontsource's own CSS lists a .woff fallback, which the build would
		// emit next to every woff2.
		expect(fontsTs).not.toMatch(/@fontsource\//);
		for (const s of fontSets) {
			const faces = s.css.match(/@font-face\s*\{/g)?.length;
			expect(s.css.match(/url\(/g)?.length, s.file).toBe(s.woff2.length);
			expect(s.css.match(/format\("woff2"\)/g)?.length, s.file).toBe(faces);
		}
		expect(cachePolicy(asset("ibm-plex-sans-latin-400-normal.woff"))).toBe(
			"never",
		);
	});

	it("embeds in exports only the font files the themes load", () => {
		// exportFontFiles.ts imports these by URL; a file no fonts-*.css uses
		// would be a separate asset that offline export could never fetch.
		const src = readFileSync("src/services/exportFontFiles.ts", "utf8");
		const embedded = [...src.matchAll(/\/files\/([^/"?]+\.woff2)\?url"/g)].map(
			(m) => m[1],
		);
		expect(embedded.length).toBeGreaterThan(0);
		const themed = new Set(fontSets.flatMap((s) => s.woff2));
		for (const f of embedded) expect(themed.has(f), f).toBe(true);
	});

	it("keeps the Excel worker out of the precache", () => {
		expect(cachePolicy(asset("excel.worker.js"))).toBe("on-use");
	});

	it("skips itself and what only the install dialog reads", () => {
		for (const f of ["sw.js", "pwa-maskable-512x512.png", "screenshot-wide.png"])
			expect(cachePolicy(f), f).toBe("never");
	});
});

import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, matchesGlob } from "node:path";
import type { Plugin } from "vite";

/**
 * Big files most sessions never need. The service worker keeps them from their
 * first use on instead of downloading them at install.
 */
const ON_USE = [
	// Carries the whole spreadsheet library; only the first Excel import
	// starts it.
	"assets/excel.worker-*.js",
	// Fonts of every theme but the default light/dark pair (src/fonts-plex.css,
	// IBM Plex). Offline before their first use, a theme and image exports in
	// it fall back through its font stack.
	"assets/fonts-{jetbrains,serif,comic}-*.css",
	"assets/{jetbrains-mono,source-serif-4,comic-neue}-*.woff2",
];

/** Read only by the operating system's install dialog. */
const NEVER = ["pwa-maskable-*.png", "screenshot-*.png"];

const matches = (globs: string[], file: string) =>
	globs.some((glob) => matchesGlob(file, glob));

/** How the service worker treats a file of the build, by its path in dist/. */
export function cachePolicy(file: string): "precache" | "on-use" | "never" {
	if (matches(ON_USE, file)) return "on-use";
	if (file === "sw.js" || matches(NEVER, file)) return "never";
	return /\.(js|css|html|png|svg|woff2|webmanifest)$/.test(file)
		? "precache"
		: "never";
}

/** Writes dist/sw.js: the file list of the finished build plus sw/sw.js. */
export function serviceWorker(): Plugin {
	return {
		name: "service-worker",
		apply: "build",
		writeBundle({ dir }) {
			if (!dir) return;
			const files = readdirSync(dir, { recursive: true, withFileTypes: true })
				.filter((entry) => entry.isFile())
				.map((entry) =>
					join(entry.parentPath, entry.name)
						.slice(join(dir, "/").length)
						.replaceAll("\\", "/"),
				)
				.sort();
			const precache = files
				.filter((file) => cachePolicy(file) === "precache")
				.map((file) => [
					file,
					createHash("sha256")
						.update(readFileSync(join(dir, file)))
						.digest("hex")
						.slice(0, 16),
				]);
			const onUse = files.filter((file) => cachePolicy(file) === "on-use");
			const source = readFileSync(join(import.meta.dirname, "sw/sw.js"), "utf8");
			writeFileSync(
				join(dir, "sw.js"),
				`const PRECACHE = ${JSON.stringify(precache)};\n` +
					`const ON_USE = ${JSON.stringify(onUse)};\n${source}`,
			);
		},
	};
}

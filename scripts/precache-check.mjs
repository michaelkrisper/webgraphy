#!/usr/bin/env node
/**
 * Checks that the service worker precache contains the app shell.
 *
 * A precache that misses it leaves the PWA unusable offline, and nothing else
 * notices (e.g. when the Workbox glob silently matches nothing).
 *
 *   node scripts/precache-check.mjs
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const DIST = "dist";

if (!existsSync(join(DIST, "index.html"))) {
	console.error(`No build found in ${DIST}/ — run \`npm run build\` first.`);
	process.exit(1);
}

const sw = readFileSync(join(DIST, "sw.js"), "utf8");
const manifest = sw.match(/\[\{[^\]]*\}\]/);
const urls = manifest
	? JSON.parse(
			manifest[0].replace(/url:/g, '"url":').replace(/revision:/g, '"revision":'),
		).map((e) => e.url)
	: [];

const shell = ["index.html", /^assets\/index-[^/]+\.js$/];
const missing = shell.filter((m) =>
	urls.every((u) => (typeof m === "string" ? u !== m : !m.test(u))),
);
if (missing.length) {
	console.error(
		`Service worker precache (${urls.length} entries) lacks the app shell:` +
			` ${missing.join(", ")}. Check the Workbox globPatterns in vite.config.ts.`,
	);
	process.exit(1);
}
console.log(`Precache: ${urls.length} entries, app shell included.`);

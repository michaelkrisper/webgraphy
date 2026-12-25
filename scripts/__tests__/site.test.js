import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";

import { buildSite } from "../site.mjs";

const out = mkdtempSync(path.join(tmpdir(), "webgraphy-site-"));
after(() => rmSync(out, { recursive: true }));

// Also throws when a module or stylesheet refers to a file that is missing.
const site = buildSite(out, { version: "1.2.3", originTrialToken: "token" });
const read = (file) => readFileSync(path.join(out, file), "utf8");
const offline = site.precache.map(([file]) => file);

describe("the site", () => {
	it("carries its version and the origin trial token", () => {
		assert.ok(read("src/version.js").includes('"1.2.3"'));
		assert.ok(
			read("index.html").includes(
				'<meta http-equiv="origin-trial" content="token">',
			),
		);
	});

	it("announces the modules the page starts with, but no lazy ones", () => {
		const page = read("index.html");
		assert.ok(page.includes('<link rel="modulepreload" href="src/ui/app.js">'));
		assert.ok(!page.includes("importDialog.js"));
	});

	it("names all modules of a worker in its first lines", () => {
		const workers = offline.filter((file) => file.endsWith(".worker.js"));
		assert.equal(workers.length, 4);
		for (const file of workers) {
			const body = readFileSync(
				path.join(import.meta.dirname, "../..", file),
				"utf8",
			);
			const head = read(file).slice(0, -body.length);
			const named = Array.from(head.matchAll(/^import "(.+)";$/gm), ([, to]) => {
				// Anything else is no address to a browser.
				assert.match(to, /^\.\.?\//, file);
				return path.posix.join(path.dirname(file), to);
			});
			for (const [, to] of body.matchAll(/^import .*"(.+)";$/gm))
				assert.ok(named.includes(path.posix.join(path.dirname(file), to)), to);
			for (const module of named) assert.ok(offline.includes(module), module);
			// Only glRenderer.js itself imports this one.
			if (file.endsWith("render.worker.js"))
				assert.ok(named.includes("src/chart/shaders.js"));
		}
	});

	it("starts offline with the default fonts and without the others", () => {
		for (const file of ["", "src/main.js", "src/ui/importDialog.js"])
			assert.ok(offline.includes(file));
		assert.ok(offline.includes("src/workers/render.worker.js"));
		assert.equal(offline.filter((file) => file.startsWith("fonts/")).length, 7);
		assert.equal(site.onUse.length, 8);
		assert.ok(!site.onUse.join().includes("plex"));
		assert.ok(read("sw.js").includes(JSON.stringify(site.precache)));
	});

	it("leaves out tests, licences and what only an installer reads", () => {
		assert.doesNotMatch(
			offline.join(),
			/__tests__|\.ts|LICENSE|sw\.js|maskable|screenshot/,
		);
	});
});

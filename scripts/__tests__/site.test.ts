import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { buildSite } from "../site.mjs";

const out = mkdtempSync(path.join(tmpdir(), "webgraphy-site-"));
afterAll(() => rmSync(out, { recursive: true }));

// Also throws when a module or stylesheet refers to a file that is missing.
const site = buildSite(out, { version: "1.2.3", originTrialToken: "token" });
const read = (file: string) => readFileSync(path.join(out, file), "utf8");
const offline = site.precache.map(([file]) => file);

describe("the site", () => {
	it("carries its version and the origin trial token", () => {
		expect(read("src/version.js")).toContain('"1.2.3"');
		expect(read("index.html")).toContain(
			'<meta http-equiv="origin-trial" content="token">',
		);
	});

	it("announces the modules the page starts with, but no lazy ones", () => {
		const page = read("index.html");
		expect(page).toContain('<link rel="modulepreload" href="src/ui/app.js">');
		expect(page).not.toContain("importDialog.js");
	});

	it("starts offline with the default fonts and without the others", () => {
		for (const file of ["index.html", "src/main.js", "src/ui/importDialog.js"])
			expect(offline).toContain(file);
		expect(offline).toContain("src/workers/render.worker.js");
		expect(offline.filter((file) => file.startsWith("fonts/"))).toHaveLength(7);
		expect(site.onUse).toHaveLength(8);
		expect(site.onUse.join()).not.toContain("plex");
		expect(read("sw.js")).toContain(JSON.stringify(site.precache));
	});

	it("leaves out tests, licences and what only an installer reads", () => {
		expect(offline.join()).not.toMatch(
			/__tests__|\.ts|LICENSE|sw\.js|maskable|screenshot/,
		);
	});
});

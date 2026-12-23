import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { resolveAppVersion } from "../appVersion.mjs";

const pkgVersion = JSON.parse(readFileSync("package.json", "utf8")).version;

const fail = () => {
	throw new Error("git unavailable");
};

describe("resolveAppVersion", () => {
	it("prefers APP_VERSION over git, without the v prefix", () => {
		const describe = () => "v0.0.1-3-gabc1234";
		assert.equal(
			resolveAppVersion({ env: { APP_VERSION: "1.3.7" }, describe }),
			"1.3.7",
		);
		assert.equal(
			resolveAppVersion({ env: { APP_VERSION: " v2.0.0\n" }, describe }),
			"2.0.0",
		);
	});

	it("treats an empty APP_VERSION as unset", () => {
		assert.equal(
			resolveAppVersion({
				env: { APP_VERSION: "" },
				pkgVersion: "1.2.0",
				describe: () => "v1.2.0-4-gabc1234",
			}),
			"1.2.0-4-gabc1234",
		);
	});

	it("shows package.json when it is ahead of the newest tag", () => {
		assert.equal(
			resolveAppVersion({
				env: {},
				pkgVersion: "1.3.0",
				describe: () => "v1.2.0-263-g0182d90-dirty",
			}),
			"1.3.0+v1.2.0-263-g0182d90-dirty",
		);
		// Tags past package.json (CI patch releases) keep the tag.
		assert.equal(
			resolveAppVersion({
				env: {},
				pkgVersion: "1.3.0",
				describe: () => "v1.3.2-3-gabc1234",
			}),
			"1.3.2-3-gabc1234",
		);
		assert.equal(
			resolveAppVersion({
				env: {},
				pkgVersion: "1.3.0",
				describe: () => "v1.3.0",
			}),
			"1.3.0",
		);
	});

	it("uses the version tag from git describe", () => {
		assert.equal(
			resolveAppVersion({
				env: {},
				pkgVersion: "1.3.0",
				describe: () => "v1.3.0",
			}),
			"1.3.0",
		);
	});

	it("falls back to package.json plus the SHA when no tag is reachable", () => {
		assert.equal(
			resolveAppVersion({ env: {}, describe: () => "abc1234" }),
			`${pkgVersion}+abc1234`,
		);
	});

	it("falls back to package.json when git is unavailable", () => {
		assert.equal(resolveAppVersion({ env: {}, describe: fail }), pkgVersion);
	});

	it("runs git describe by default", () => {
		assert.match(resolveAppVersion({ env: {} }), /^\d+\.\d+\.\d+/);
	});
});

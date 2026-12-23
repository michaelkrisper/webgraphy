import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";

import {
	compareVersions,
	main,
	nextVersion,
	parseVersion,
	readRepoState,
} from "../next-version.mjs";

describe("parseVersion", () => {
	it("parses vX.Y.Z tags and plain X.Y.Z versions", () => {
		assert.deepEqual(parseVersion("v1.12.3"), [1, 12, 3]);
		assert.deepEqual(parseVersion("1.12.3", false), [1, 12, 3]);
	});

	it("rejects pre-releases, partial versions and the wrong prefix", () => {
		for (const tag of ["v1.2.3-rc.1", "v1.2", "1.2.3", "release-1", "vx.y.z"]) {
			assert.equal(parseVersion(tag), undefined);
		}
		assert.equal(parseVersion("v1.2.3", false), undefined);
	});
});

describe("compareVersions", () => {
	it("orders numerically, not lexically", () => {
		assert.ok(compareVersions([1, 10, 0], [1, 9, 9]) > 0);
		assert.ok(compareVersions([2, 0, 0], [10, 0, 0]) < 0);
		assert.equal(compareVersions([1, 2, 3], [1, 2, 3]), 0);
	});
});

describe("nextVersion", () => {
	it("increments the patch of the highest tag", () => {
		assert.equal(
			nextVersion({
				pkgVersion: "1.2.0",
				tags: ["v1.2.0", "v1.10.0", "v1.9.4", "v0.3.6"],
			}),
			"1.10.1",
		);
	});

	it("uses package.json when it is ahead of every tag", () => {
		assert.equal(nextVersion({ pkgVersion: "1.3.0", tags: ["v1.2.0"] }), "1.3.0");
		assert.equal(nextVersion({ pkgVersion: "2.0.0", tags: ["v1.9.9"] }), "2.0.0");
	});

	it("keeps counting patches once package.json has been released", () => {
		assert.equal(
			nextVersion({ pkgVersion: "1.3.0", tags: ["v1.2.0", "v1.3.0"] }),
			"1.3.1",
		);
		assert.equal(
			nextVersion({ pkgVersion: "1.3.0", tags: ["v1.3.0", "v1.3.4"] }),
			"1.3.5",
		);
	});

	it("reuses the tag already on the released commit", () => {
		assert.equal(
			nextVersion({
				pkgVersion: "1.3.0",
				tags: ["v1.3.0", "v1.3.1"],
				headTags: ["v1.3.1"],
			}),
			"1.3.1",
		);
	});

	it("ignores tags that are not plain vX.Y.Z", () => {
		assert.equal(
			nextVersion({
				pkgVersion: "1.2.0",
				tags: ["v1.2.0", "v9.0.0-beta", "latest"],
				headTags: ["v9.0.0-beta"],
			}),
			"1.2.1",
		);
	});

	it("falls back to package.json without any version tag", () => {
		assert.equal(nextVersion({ pkgVersion: "0.1.0", tags: [] }), "0.1.0");
	});

	it("rejects a package.json version that is not X.Y.Z", () => {
		assert.throws(
			() => nextVersion({ pkgVersion: "1.3.0-rc.1", tags: [] }),
			/not X\.Y\.Z/,
		);
	});
});

describe("readRepoState and the CLI", () => {
	let dir;

	afterEach(() => {
		if (dir) rmSync(dir, { recursive: true, force: true });
		dir = undefined;
		mock.restoreAll();
	});

	/** A throwaway repository; ignores the developer's git config. */
	function repo(pkgVersion) {
		dir = mkdtempSync(join(tmpdir(), "next-version-"));
		const cwd = dir;
		const git = (...args) =>
			execFileSync("git", args, {
				cwd,
				env: {
					...process.env,
					GIT_CONFIG_GLOBAL: "/dev/null",
					GIT_CONFIG_NOSYSTEM: "1",
					GIT_AUTHOR_NAME: "test",
					GIT_AUTHOR_EMAIL: "test@example.com",
					GIT_COMMITTER_NAME: "test",
					GIT_COMMITTER_EMAIL: "test@example.com",
				},
				stdio: "ignore",
			});
		writeFileSync(
			join(cwd, "package.json"),
			JSON.stringify({ version: pkgVersion }),
		);
		git("init", "-q");
		git("add", ".");
		git("commit", "-q", "-m", "one");
		return { cwd, git };
	}

	it("lists version tags and the ones on HEAD", () => {
		const { cwd, git } = repo("1.3.0");
		git("tag", "v1.2.0");
		git("tag", "-a", "v1.3.0", "-m", "v1.3.0");
		git("commit", "-q", "--allow-empty", "-m", "two");
		git("tag", "other");

		const state = readRepoState(cwd);
		assert.equal(state.pkgVersion, "1.3.0");
		assert.deepEqual(state.tags.sort(), ["v1.2.0", "v1.3.0"]);
		assert.deepEqual(state.headTags, []);
		assert.equal(nextVersion(state), "1.3.1");

		git("tag", "-a", "v1.3.1", "-m", "v1.3.1");
		assert.deepEqual(readRepoState(cwd).headTags, ["v1.3.1"]);
		assert.equal(nextVersion(readRepoState(cwd)), "1.3.1");
	});

	it("works in a repository without tags", () => {
		const { cwd } = repo("0.1.0");
		assert.deepEqual(readRepoState(cwd), {
			pkgVersion: "0.1.0",
			tags: [],
			headTags: [],
		});
	});

	it("prints the version and exits 0", () => {
		const { cwd, git } = repo("1.3.0");
		git("tag", "v1.3.0");
		git("commit", "-q", "--allow-empty", "-m", "two");
		const log = mock.method(console, "log", () => {});
		assert.equal(main(cwd), 0);
		assert.deepEqual(log.mock.calls.at(-1).arguments, ["1.3.1"]);
	});

	it("reports an invalid package.json version and exits 1", () => {
		const { cwd } = repo("next");
		const error = mock.method(console, "error", () => {});
		assert.equal(main(cwd), 1);
		assert.match(error.mock.calls[0].arguments[0], /not X\.Y\.Z/);
	});

	it("runs as a script from any working directory", () => {
		const script = join(
			dirname(fileURLToPath(import.meta.url)),
			"../next-version.mjs",
		);
		const out = execFileSync(process.execPath, [script], {
			cwd: tmpdir(),
			encoding: "utf8",
		});
		assert.match(out, /^\d+\.\d+\.\d+\n$/);
	});
});

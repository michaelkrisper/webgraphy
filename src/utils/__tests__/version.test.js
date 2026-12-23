import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { releaseVersion } from "../version.js";

describe("releaseVersion", () => {
	for (const [raw, shown] of [
		["1.2.0", "v1.2.0"],
		["1.2.0-219-gabc1234-dirty", "v1.2.0"],
		["1.2.0-dirty", "v1.2.0"],
		["1.2.0+abc1234", "v1.2.0"],
		["v10.20.30-1-gdeadbee", "v10.20.30"],
	])
		it(`reads ${raw} as ${shown}`, () => {
			assert.equal(releaseVersion(raw), shown);
		});

	it("shows anything else unchanged", () => {
		assert.equal(releaseVersion("abc1234"), "abc1234");
	});
});

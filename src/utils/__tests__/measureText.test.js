import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { fitText } from "../measureText.js";

describe("fitText", () => {
	const fit = (text, room) =>
		fitText(text, room, (t) => t.length * 10, 10, true);

	it("cuts only what is too long", () => {
		assert.equal(fit("abc", 30), "abc");
		assert.equal(fit("abcdefgh", 50), "abcd…");
		assert.equal(fit("abc defgh", 50), "abc…");
		assert.equal(fit("abc", 15), "");
		assert.equal(fit("", 0), "");
	});
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { escapeHTML } from "../dom.js";

describe("escapeHTML", () => {
	it("should escape special HTML characters", () => {
		const input = '<script>alert("XSS & risk")</script>';
		const expected =
			"&lt;script&gt;alert(&quot;XSS &amp; risk&quot;)&lt;/script&gt;";
		assert.equal(escapeHTML(input), expected);
	});

	it("should escape single quotes", () => {
		const input = "It's a test";
		const expected = "It&#039;s a test";
		assert.equal(escapeHTML(input), expected);
	});

	it("should escape backticks", () => {
		const input = "Template `literal` injection";
		const expected = "Template &#x60;literal&#x60; injection";
		assert.equal(escapeHTML(input), expected);
	});

	it("should handle strings without special characters", () => {
		const input = "Normal string 123";
		assert.equal(escapeHTML(input), input);
	});

	it("should handle empty strings", () => {
		assert.equal(escapeHTML(""), "");
	});

	it("should handle null and undefined", () => {
		assert.equal(escapeHTML(null), "");
		assert.equal(escapeHTML(undefined), "");
	});
});

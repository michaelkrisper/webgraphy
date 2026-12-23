import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

import { secureJSONParse, JSONParseError } from "../json.js";

describe("JSONParseError", () => {
	it("should create an error with message and name", () => {
		const error = new JSONParseError("test message");
		assert.ok(error instanceof Error);
		assert.equal(error.name, "JSONParseError");
		assert.equal(error.message, "test message");
		assert.equal(error.cause, undefined);
	});

	it("should create an error with options", () => {
		const cause = new Error("cause error");
		const error = new JSONParseError("test message", { cause });
		assert.equal(error.cause, cause);
	});
});

describe("secureJSONParse", () => {
	it("should parse valid JSON", () => {
		const json = '{"a": 1, "b": "test", "c": [1, 2, 3]}';
		const result = secureJSONParse(json);
		assert.deepEqual(result, { a: 1, b: "test", c: [1, 2, 3] });
	});

	it("should filter out __proto__ key", () => {
		const json = '{"a": 1, "__proto__": {"polluted": "yes"}}';
		const result = secureJSONParse(json);
		assert.deepEqual(result, { a: 1 });
		assert.equal(Object.getPrototypeOf(result), Object.prototype);
		// In JS, result.__proto__ is still the Object prototype, but it shouldn't have been polluted.
		assert.equal({}.polluted, undefined);
	});

	it("should filter out prototype key", () => {
		const json = '{"a": 1, "prototype": {"polluted": "yes"}}';
		const result = secureJSONParse(json);
		assert.deepEqual(result, { a: 1 });
		assert.equal(result.prototype, undefined);
	});

	it("should filter out constructor key", () => {
		const json = '{"a": 1, "constructor": {"prototype": {"polluted": "yes"}}}';
		const result = secureJSONParse(json);
		assert.deepEqual(result, { a: 1 });
		assert.equal(result.constructor, Object);
	});

	it("should filter out dangerous keys in nested objects", () => {
		const json = '{"nested": {"__proto__": {"polluted": "yes"}, "valid": 123}}';
		const result = secureJSONParse(json);
		assert.deepEqual(result.nested, { valid: 123 });
		assert.ok(!("polluted" in result.nested.__proto__));
	});

	it("should filter out dangerous keys in arrays", () => {
		const json = '[{"__proto__": {"polluted": "yes"}}, {"valid": 1}]';
		const result = secureJSONParse(json);
		assert.deepEqual(result, [{}, { valid: 1 }]);
	});

	it("should filter out dangerous keys in deeply nested structures", () => {
		// Note: We use computed property names or raw strings because JSON.stringify
		// skips __proto__ when defined directly in an object literal.
		const json = JSON.stringify({
			level1: {
				["__proto__"]: { polluted: "level1" },
				level2: [
					{
						constructor: { prototype: { polluted: "level2" } },
						valid: true,
					},
					{
						prototype: { polluted: "level2_alt" },
						nested: {
							["__proto__"]: { polluted: "level3" },
						},
					},
				],
			},
		});
		const result = secureJSONParse(json);
		assert.ok(!("polluted" in result.level1.__proto__));
		assert.equal(result.level1.level2[0].constructor, Object);
		assert.equal(result.level1.level2[0].valid, true);
		assert.equal(result.level1.level2[1].prototype, undefined);
		assert.ok(!("polluted" in result.level1.level2[1].nested.__proto__));

		// Check global state
		assert.equal({}.polluted, undefined);
	});

	it("should throw error for invalid JSON", () => {
		const json = '{"invalid": }';
		assert.throws(() => secureJSONParse(json), JSONParseError);

		try {
			secureJSONParse(json);
			assert.fail("Should have thrown");
		} catch (error) {
			assert.ok(error instanceof JSONParseError);
			assert.equal(error.name, "JSONParseError");
			assert.ok(error.cause instanceof SyntaxError);
			assert.ok(error.message.includes("Unexpected"));
		}
	});

	it("should map standard Error objects to JSONParseError with the same message", () => {
		const originalParse = JSON.parse;
		JSON.parse = mock.fn(() => {
			throw new Error("Custom parsing error");
		});

		try {
			secureJSONParse('{"test": 1}');
			assert.fail("Should have thrown");
		} catch (error) {
			assert.ok(error instanceof JSONParseError);
			assert.equal(error.message, "Custom parsing error");
			assert.ok(error.cause instanceof Error);
		} finally {
			JSON.parse = originalParse;
		}
	});

	it("should fallback to default error message if thrown value is not an Error", () => {
		// Mock JSON.parse to throw a string instead of an Error object
		const originalParse = JSON.parse;
		JSON.parse = mock.fn(() => {
			throw "String error";
		});

		try {
			secureJSONParse('{"test": 1}');
			assert.fail("Should have thrown");
		} catch (error) {
			assert.ok(error instanceof JSONParseError);
			assert.equal(error.message, "Invalid JSON");
			assert.equal(error.cause, "String error");
		} finally {
			JSON.parse = originalParse;
		}
	});

	it("should handle null thrown values gracefully", () => {
		const originalParse = JSON.parse;
		JSON.parse = mock.fn(() => {
			throw null;
		});

		try {
			secureJSONParse('{"test": 1}');
			assert.fail("Should have thrown");
		} catch (error) {
			assert.ok(error instanceof JSONParseError);
			assert.equal(error.message, "Invalid JSON");
			assert.equal(error.cause, null);
		} finally {
			JSON.parse = originalParse;
		}
	});
});

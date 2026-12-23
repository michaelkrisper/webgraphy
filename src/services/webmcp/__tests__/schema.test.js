import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { validateInput } from "../schema.js";

const schema = {
	type: "object",
	properties: {
		name: { type: "string", minLength: 1, maxLength: 5 },
		code: { type: "string", pattern: "^[a-z]+$" },
		mode: { type: "string", enum: ["a", "b"] },
		count: { type: "integer", minimum: 1, maximum: 9 },
		ratio: { type: "number" },
		width: { type: "number", minimum: 0.5, maximum: 10 },
		flag: { type: "boolean" },
		either: {
			anyOf: [
				{ type: "integer", minimum: 1, maximum: 3 },
				{ type: "string", enum: ["new"] },
			],
		},
	},
	required: ["name"],
	additionalProperties: false,
};

describe("validateInput", () => {
	it("accepts valid input and treats null as an omitted optional", () => {
		assert.equal(validateInput(schema, { name: "ok" }), null);
		assert.equal(
			validateInput(schema, {
				name: "ok",
				code: "abc",
				mode: "b",
				count: 9,
				ratio: -0.5,
				flag: false,
				either: "new",
			}),
			null,
		);
		assert.equal(validateInput(schema, { name: "ok", count: null }), null);
	});

	it("names the offending argument", () => {
		assert.equal(validateInput(schema, {}), 'Missing required property "name"');
		assert.equal(
			validateInput(schema, { name: null }),
			'Missing required property "name"',
		);
		assert.equal(validateInput(schema, { name: "" }), '"name" must not be empty');
		assert.equal(
			validateInput(schema, { name: "toolong" }),
			'"name" must be at most 5 characters',
		);
		assert.match(
			validateInput(schema, { name: "x", code: "A1" }),
			/invalid format: \^\[a-z\]\+\$/,
		);
		assert.equal(
			validateInput(schema, { name: "x", mode: "c" }),
			'"mode" must be one of "a", "b"',
		);
		assert.equal(
			validateInput(schema, { name: "x", count: 0 }),
			'"count" must be an integer from 1 to 9',
		);
		assert.match(
			validateInput(schema, { name: "x", count: 2.5 }),
			/"count" must be an integer/,
		);
		assert.equal(
			validateInput(schema, { name: "x", ratio: Number.NaN }),
			'"ratio" must be a number',
		);
		assert.equal(
			validateInput(schema, { name: "x", ratio: "1" }),
			'"ratio" must be a number',
		);
		assert.equal(
			validateInput(schema, { name: "x", width: 0.25 }),
			'"width" must be a number from 0.5 to 10',
		);
		assert.equal(
			validateInput(schema, { name: "x", flag: "yes" }),
			'"flag" must be a boolean',
		);
		assert.equal(
			validateInput(schema, { name: "x", either: 4 }),
			'"either" must be an integer from 1 to 3 or one of "new"',
		);
		assert.match(
			validateInput(schema, { name: "x", extra: 1 }),
			/^Unknown property "extra". Allowed: name, code/,
		);
		assert.equal(validateInput(schema, []), "Input must be a JSON object");
	});

	it("treats missing input as an empty object", () => {
		assert.equal(
			validateInput({ type: "object", additionalProperties: false }, undefined),
			null,
		);
		assert.equal(validateInput({ type: "object" }, { anything: 1 }), null);
		assert.equal(
			validateInput({ type: "object", additionalProperties: false }, { a: 1 }),
			'Unknown property "a". This tool takes no input',
		);
	});

	it("rejects keys inherited from Object.prototype as unknown", () => {
		for (const key of [
			"constructor",
			"toString",
			"__proto__",
			"hasOwnProperty",
		]) {
			// JSON.parse makes "__proto__" an own key, as agent input would.
			const input = JSON.parse(`{"name": "x", "${key}": 1}`);
			assert.match(
				validateInput(schema, input),
				new RegExp(`^Unknown property "${key}"`),
			);
		}
	});
});

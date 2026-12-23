import assert from "node:assert/strict";
import { describe, it } from "node:test";

import * as z from "../schema.js";

describe("schema", () => {
	const Item = z.object({
		id: z.string(),
		size: z.number(1, 10),
		kind: z.withDefault(z.oneOf(["a", "b"]), "a"),
		note: z.optional(z.string()),
		width: z.lenient(z.number()),
		on: z.boolean(),
	});
	const valid = { id: "x", size: 1, on: true };

	it("fills defaults, drops unknown keys and leaves absent keys out", () => {
		const parsed = Item.safeParse({ ...valid, extra: 1 });
		assert.deepEqual(parsed.data, { ...valid, kind: "a" });
	});

	it("returns a copy, not the input", () => {
		const list = z.array(Item);
		const input = [{ ...valid, kind: "b" }];
		const parsed = list.safeParse(input);
		assert.deepEqual(parsed.data, input);
		assert.notEqual(parsed.data, input);
		assert.notEqual(parsed.data?.[0], input[0]);
	});

	for (const [_name, value] of [
		["a missing key", { id: "x", on: true }],
		["a number out of range", { ...valid, size: 11 }],
		["NaN", { ...valid, size: Number.NaN }],
		["a wrong type for an optional key", { ...valid, note: 1 }],
		["null for an optional key", { ...valid, note: null }],
		["an unknown choice", { ...valid, kind: "c" }],
		["a truthy non-boolean", { ...valid, on: 1 }],
		["an array", [valid]],
		["null", null],
	])
		it(`rejects ${_name}`, () => {
			assert.equal(Item.safeParse(value).success, false);
		});

	it("treats a wrong lenient value as missing", () => {
		const parsed = Item.safeParse({ ...valid, width: "wide" });
		assert.deepEqual(parsed.data, { ...valid, kind: "a" });
	});

	it("names the place of the first error", () => {
		const Nested = z.object({ items: z.array(Item) });
		const parsed = Nested.safeParse({ items: [valid, { ...valid, id: 5 }] });
		assert.equal(parsed.error?.message, "items[1].id: expected a string");
	});

	it("checks an object as a whole", () => {
		const Range = z.object(
			{ min: z.number(), max: z.number() },
			(r) => r.min < r.max,
		);
		assert.equal(Range.safeParse({ min: 0, max: 1 }).success, true);
		assert.equal(Range.safeParse({ min: 1, max: 0 }).success, false);
	});

	it("does not swallow errors that are not about the data", () => {
		const Broken = z.object({}, () => {
			throw new TypeError("bug");
		});
		assert.throws(() => Broken.safeParse({}), TypeError);
	});
});

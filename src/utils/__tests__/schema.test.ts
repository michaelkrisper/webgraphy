import { describe, expect, it } from "vitest";
import * as z from "../schema";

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
		expect(parsed.data).toStrictEqual({ ...valid, kind: "a" });
	});

	it("returns a copy, not the input", () => {
		const list = z.array(Item);
		const input = [{ ...valid, kind: "b" }];
		const parsed = list.safeParse(input);
		expect(parsed.data).toStrictEqual(input);
		expect(parsed.data).not.toBe(input);
		expect(parsed.data?.[0]).not.toBe(input[0]);
	});

	it.each([
		["a missing key", { id: "x", on: true }],
		["a number out of range", { ...valid, size: 11 }],
		["NaN", { ...valid, size: Number.NaN }],
		["a wrong type for an optional key", { ...valid, note: 1 }],
		["null for an optional key", { ...valid, note: null }],
		["an unknown choice", { ...valid, kind: "c" }],
		["a truthy non-boolean", { ...valid, on: 1 }],
		["an array", [valid]],
		["null", null],
	])("rejects %s", (_name, value) => {
		expect(Item.safeParse(value).success).toBe(false);
	});

	it("treats a wrong lenient value as missing", () => {
		const parsed = Item.safeParse({ ...valid, width: "wide" });
		expect(parsed.data).toStrictEqual({ ...valid, kind: "a" });
	});

	it("names the place of the first error", () => {
		const Nested = z.object({ items: z.array(Item) });
		const parsed = Nested.safeParse({ items: [valid, { ...valid, id: 5 }] });
		expect(parsed.error?.message).toBe("items[1].id: expected a string");
	});

	it("checks an object as a whole", () => {
		const Range = z.object(
			{ min: z.number(), max: z.number() },
			(r) => r.min < r.max,
		);
		expect(Range.safeParse({ min: 0, max: 1 }).success).toBe(true);
		expect(Range.safeParse({ min: 1, max: 0 }).success).toBe(false);
	});

	it("does not swallow errors that are not about the data", () => {
		const Broken = z.object({}, () => {
			throw new TypeError("bug");
		});
		expect(() => Broken.safeParse({})).toThrow(TypeError);
	});
});

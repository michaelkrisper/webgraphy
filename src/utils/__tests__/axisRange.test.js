import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { near } from "../../__tests__/assertions.js";

import {
	formatAxisValue,
	parseAxisValue,
	validateAxisRange,
} from "../axisRange.js";

const local = (y, mo, d, h = 0, mi = 0, s = 0, ms = 0) =>
	new Date(y, mo, d, h, mi, s, ms).getTime() / 1000;

describe("parseAxisValue", () => {
	it("reads plain and scientific numbers", () => {
		assert.equal(parseAxisValue("42", false), 42);
		assert.equal(parseAxisValue(" -1.5 ", false), -1.5);
		assert.equal(parseAxisValue(".5", false), 0.5);
		assert.equal(parseAxisValue("1e-3", false), 0.001);
		assert.equal(parseAxisValue("2.5E+6", false), 2.5e6);
	});

	it("rejects what Number() would wrongly accept", () => {
		assert.equal(parseAxisValue("", false), NaN);
		assert.equal(parseAxisValue("   ", false), NaN);
		assert.equal(parseAxisValue("0x10", false), NaN);
		assert.equal(parseAxisValue("Infinity", false), NaN);
		assert.equal(parseAxisValue("12abc", false), NaN);
		assert.equal(parseAxisValue("2024-03-05", false), NaN);
	});

	it("reads dates in the axis' display form as local time", () => {
		assert.equal(parseAxisValue("05.03.2024", true), local(2024, 2, 5));
		assert.equal(
			parseAxisValue("05.03.2024, 12:30", true),
			local(2024, 2, 5, 12, 30),
		);
		assert.equal(
			parseAxisValue("05.03.2024, 12:30:15,5", true),
			local(2024, 2, 5, 12, 30, 15, 500),
		);
		assert.equal(
			parseAxisValue("5.3.2024 08:00:00", true),
			local(2024, 2, 5, 8, 0, 0),
		);
	});

	it("reads ISO dates and keeps numbers as epoch seconds on date axes", () => {
		assert.equal(parseAxisValue("2024-03-05", true), local(2024, 2, 5));
		assert.equal(
			parseAxisValue("2024-03-05T00:00:00Z", true),
			Date.UTC(2024, 2, 5) / 1000,
		);
		assert.equal(parseAxisValue("1700000000", true), 1700000000);
		assert.equal(
			parseAxisValue("2024-03-05 12:30:15.5", true),
			local(2024, 2, 5, 12, 30, 15, 500),
		);
		assert.equal(parseAxisValue("2024-3-5T08:00", true), local(2024, 2, 5, 8, 0));
		assert.equal(parseAxisValue("2024-02-31 12:00", true), NaN);
	});

	it("rejects impossible dates instead of rolling them over", () => {
		assert.equal(parseAxisValue("31.02.2024", true), NaN);
		assert.equal(parseAxisValue("05.13.2024", true), NaN);
		assert.equal(parseAxisValue("05.03.2024, 25:00", true), NaN);
		assert.equal(parseAxisValue("not a date", true), NaN);
	});
});

describe("formatAxisValue", () => {
	it("round-trips through parseAxisValue", () => {
		for (const v of [0, -3.25, 1e-7, 123456.789, 0.1 + 0.2]) {
			const text = formatAxisValue(v, false);
			near(parseAxisValue(text, false), v, 10);
		}
		assert.equal(formatAxisValue(0.1 + 0.2, false), "0.3");
		const t = local(2024, 2, 5, 12, 30, 15, 500);
		// Not the localised axis form: "03/05/2024" would read back as 3 May
		// in half the world.
		assert.equal(formatAxisValue(t, true), "2024-03-05 12:30:15.5");
		assert.equal(parseAxisValue(formatAxisValue(t, true), true), t);
	});
});

describe("validateAxisRange", () => {
	const lin = { isDate: false, log: false };
	it("accepts min < max", () => {
		assert.deepEqual(validateAxisRange("-1", "1e2", lin), {
			ok: true,
			min: -1,
			max: 100,
		});
	});

	it("flags the offending field", () => {
		assert.partialDeepStrictEqual(validateAxisRange("x", "1", lin), {
			ok: false,
			field: "min",
		});
		assert.partialDeepStrictEqual(validateAxisRange("1", "", lin), {
			ok: false,
			field: "max",
		});
		assert.deepEqual(validateAxisRange("5", "5", lin), {
			ok: false,
			field: "max",
			error: "Max must be greater than Min",
		});
		assert.partialDeepStrictEqual(validateAxisRange("6", "5", lin), {
			ok: false,
		});
	});

	it("requires a positive min on a log axis", () => {
		const log = { isDate: false, log: true };
		assert.deepEqual(validateAxisRange("0", "10", log), {
			ok: false,
			field: "min",
			error: "Min must be greater than 0 on a log axis",
		});
		assert.partialDeepStrictEqual(validateAxisRange("-1", "10", log), {
			field: "min",
		});
		assert.deepEqual(validateAxisRange("1e-3", "10", log), {
			ok: true,
			min: 0.001,
			max: 10,
		});
		// Linear axes take non-positive ranges.
		assert.partialDeepStrictEqual(validateAxisRange("0", "10", lin), {
			ok: true,
		});
	});

	it("takes dates on date axes", () => {
		const date = { isDate: true, log: false };
		assert.deepEqual(validateAxisRange("01.01.2024", "2024-02-01", date), {
			ok: true,
			min: local(2024, 0, 1),
			max: local(2024, 1, 1),
		});
		assert.partialDeepStrictEqual(
			validateAxisRange("01.02.2024", "01.01.2024", date),
			{
				ok: false,
				field: "max",
			},
		);
		assert.deepEqual(validateAxisRange("soon", "01.01.2024", date), {
			ok: false,
			field: "min",
			error: "Min must be a number or date",
		});
	});
});

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";

import { parseDate, parseValue } from "../value-parser.js";

describe("parseDate", () => {
	it("should parse date without format using standard Date", () => {
		const val = "2023-10-15T12:00:00Z";
		const expected = new Date(val).getTime() / 1000;
		assert.equal(parseDate(val), expected);
	});

	describe("date-only strings", () => {
		const tz = process.env.TZ;
		beforeEach(() => {
			// A zone off UTC, or local and UTC midnight would coincide.
			process.env.TZ = "America/New_York";
		});
		afterEach(() => {
			// Assigning undefined would set the zone to "undefined", i.e. UTC.
			if (tz === undefined) delete process.env.TZ;
			else process.env.TZ = tz;
		});

		it("parse as local midnight, the same as the formatted path", () => {
			const local = new Date(2024, 2, 5).getTime() / 1000;
			assert.notEqual(local, Date.UTC(2024, 2, 5) / 1000);
			assert.equal(parseDate("2024-03-05"), local);
			assert.equal(parseDate("2024-03-05", "YYYY-MM-DD"), local);
			assert.equal(parseDate("2024-03"), new Date(2024, 2, 1).getTime() / 1000);
		});

		it("keep an explicit time or offset as given", () => {
			assert.equal(parseDate("2024-03-05T00:00:00Z"), Date.UTC(2024, 2, 5) / 1000);
			assert.equal(
				parseDate("2024-03-05T10:00"),
				new Date(2024, 2, 5, 10).getTime() / 1000,
			);
			assert.equal(parseDate("2024-13-45"), NaN);
		});
	});

	it("should parse date with full format", () => {
		// "YYYY-MM-DD HH:mm:ss"
		const val = "2023-10-15 14:30:45";
		const format = "YYYY-MM-DD HH:mm:ss";

		const expectedDate = new Date();
		expectedDate.setFullYear(2023, 9, 15);
		expectedDate.setHours(14, 30, 45, 0);

		assert.equal(parseDate(val, format), expectedDate.getTime() / 1000);
	});

	it("should parse date with partial format", () => {
		// "YYYY-MM"
		const val = "2023-10";
		const format = "YYYY-MM";

		const expectedDate = new Date();
		expectedDate.setFullYear(2023, 9, 1);
		expectedDate.setHours(0, 0, 0, 0);

		assert.equal(parseDate(val, format), expectedDate.getTime() / 1000);
	});

	it("should fallback to standard Date parsing if computed fields are NaN", () => {
		// e.g. "invalid" with format "YYYY-MM"
		const val = "invalid";
		const format = "YYYY-MM";

		const expected = new Date(val).getTime() / 1000;
		assert.equal(parseDate(val, format), expected);
	});

	it("should correctly handle cached format indices", () => {
		const val1 = "2023-10-15";
		const val2 = "2024-11-16";
		const format = "YYYY-MM-DD";

		const expectedDate1 = new Date();
		expectedDate1.setFullYear(2023, 9, 15);
		expectedDate1.setHours(0, 0, 0, 0);

		const expectedDate2 = new Date();
		expectedDate2.setFullYear(2024, 10, 16);
		expectedDate2.setHours(0, 0, 0, 0);

		assert.equal(parseDate(val1, format), expectedDate1.getTime() / 1000);
		assert.equal(parseDate(val2, format), expectedDate2.getTime() / 1000);
	});
});

describe("parseDate with a format", () => {
	const local = (...a) => new Date(...a).getTime() / 1000;

	for (const [val, format, expected] of [
		["05.03.2024 12:30:15", "DD.MM.YYYY HH:mm:ss", local(2024, 2, 5, 12, 30, 15)],
		["5.3.2024 7:05", "DD.MM.YYYY HH:mm", local(2024, 2, 5, 7, 5)],
		["05.03.2024", "DD.MM.YYYY HH:mm", local(2024, 2, 5)],
		["05.03.24", "DD.MM.YY", local(2024, 2, 5)],
		["05.03.98", "DD.MM.YY", local(1998, 2, 5)],
		["20240305 1230", "YYYYMMDD HHmm", local(2024, 2, 5, 12, 30)],
		["3/5/2024 2:30 PM", "MM/DD/YYYY hh:mm A", local(2024, 2, 5, 14, 30)],
		["3/5/2024 12:30 am", "MM/DD/YYYY hh:mm A", local(2024, 2, 5, 0, 30)],
		["Mar 5 2024", "MMM D YYYY", local(2024, 2, 5)],
	])
		it(`${val} as ${format}`, () => {
			assert.equal(parseDate(val, format), expected);
		});

	it("keeps fractions of a second", () => {
		const base = local(2024, 2, 5, 12, 0, 0);
		const format = "YYYY-MM-DD HH:mm:ss";
		assert.equal(parseDate("2024-03-05 12:00:00,123", format), base + 0.123);
		assert.equal(parseDate("2024-03-05 12:00:00.5", format), base + 0.5);
	});

	for (const val of ["25.13.2024", "31.02.2024", "05.03."])
		it(`leaves ${val} empty instead of rolling it over`, () => {
			assert.equal(parseDate(val, "DD.MM.YYYY"), NaN);
		});
});

describe("parseValue", () => {
	for (const [val, isComma, expected] of [
		["1,234.5", false, 1234.5],
		["12,345,678.25", false, 12345678.25],
		["1'234.5", false, 1234.5],
		["1 234", false, 1234],
		["1.234,5", true, 1234.5],
		["-1.234.567", true, -1234567],
		["0.123", true, 0.123],
		["12,5 V", true, 12.5],
		["0", false, 0],
		["-2e-3", false, -0.002],
		["Infinity", false, NaN],
	])
		it(`reads ${val} (decimal comma: ${isComma})`, () => {
			assert.equal(parseValue(val, null, isComma, new Map()), expected);
		});

	it("should return NaN for empty, null, or undefined values", () => {
		assert.equal(parseValue("", null, false, new Map()), NaN);
		assert.equal(parseValue(undefined, null, false, new Map()), NaN);
		assert.equal(parseValue(null, null, false, new Map()), NaN);
	});

	it("should parse date type", () => {
		const config = { type: "date", dateFormat: "YYYY-MM-DD" };
		const val = "2023-10-15";
		const expectedDate = new Date();
		expectedDate.setFullYear(2023, 9, 15);
		expectedDate.setHours(0, 0, 0, 0);

		assert.equal(
			parseValue(val, config, false, new Map()),
			expectedDate.getTime() / 1000,
		);
	});

	it("should parse categorical type and update map", () => {
		const config = { type: "categorical" };
		const map = new Map();

		assert.equal(parseValue("A", config, false, map), 0);
		assert.equal(map.get("A"), 0);

		assert.equal(parseValue("B", config, false, map), 1);
		assert.equal(map.get("B"), 1);

		assert.equal(parseValue("A", config, false, map), 0);
	});

	it("should parse numeric value with or without comma", () => {
		assert.equal(parseValue("123.45", null, false, new Map()), 123.45);
		assert.equal(parseValue("123,45", null, true, new Map()), 123.45);
		assert.equal(parseValue("abc", null, false, new Map()), NaN);
	});
});

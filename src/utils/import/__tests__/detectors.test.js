import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
	calculateDelimiterScore,
	detectDelimiter,
	detectDecimalPoint,
	detectColumnTypeAndFormat,
} from "../detectors.js";

describe("detectors", () => {
	describe("calculateDelimiterScore", () => {
		it("should score higher for consistent delimiters", () => {
			const lines = ["a,b,c", "d,e,f", "g,h,i"];
			const commaScore = calculateDelimiterScore(lines, ",");
			const semiScore = calculateDelimiterScore(lines, ";");
			assert.ok(commaScore > semiScore);
		});
	});

	describe("detectDelimiter", () => {
		it("should detect comma", () => {
			assert.equal(detectDelimiter("a,b\nc,d", "csv"), ",");
		});
		it("should detect semicolon", () => {
			assert.equal(detectDelimiter("a;b\nc;d", "csv"), ";");
		});
		it("should return comma for non-csv/excel types", () => {
			assert.equal(detectDelimiter("a;b", "json"), ",");
		});
	});

	describe("detectDecimalPoint", () => {
		it("should detect dot", () => {
			assert.equal(detectDecimalPoint("1.23,4.56", ","), ".");
		});
		it("should detect comma", () => {
			assert.equal(detectDecimalPoint("1,23;4,56", ";"), ",");
		});
		for (const [_name, text, delimiter, expected] of [
			["dates are no evidence", "05.03.2024 12:30;1,5", ";", ","],
			["the last of two marks", "1.234,5", ";", ","],
			["the last of two marks", '"1,234.5"', ",", "."],
			["a repeated mark groups", "1.234.567", ";", ","],
			["a lone group of three", "1,234;5,678", ";", ","],
			["a quoted thousand", '1,"1,234"', ",", "."],
			["integers only", "1;2", ";", "."],
		])
			it(`${_name}: ${text}`, () => {
				assert.equal(detectDecimalPoint(text, delimiter), expected);
			});
	});

	describe("detectColumnTypeAndFormat", () => {
		it("should detect ignore for empty string", () => {
			assert.deepEqual(detectColumnTypeAndFormat([""], "."), { type: "ignore" });
		});
		it("should detect numeric", () => {
			assert.deepEqual(detectColumnTypeAndFormat(["1.23"], "."), {
				type: "numeric",
				dateFormat: undefined,
			});
		});
		it("should detect date", () => {
			assert.deepEqual(detectColumnTypeAndFormat(["2023-01-01"], "."), {
				type: "date",
				dateFormat: "YYYY-MM-DD",
			});
		});
		for (const [values, type, dateFormat] of [
			[["05.03.2024 12:30"], "date", "DD.MM.YYYY HH:mm"],
			[["5.3.24 7:05:01"], "date", "DD.MM.YY HH:mm:ss"],
			[["01/05/2024", "01/25/2024"], "date", "MM/DD/YYYY"],
			[["01/05/2024", "02/05/2024"], "date", "DD/MM/YYYY"],
			[["3/5/2024 2:30 PM"], "date", "MM/DD/YYYY hh:mm A"],
			[["2024-03-05T12:00:00.123"], "date", "YYYY-MM-DD HH:mm:ss"],
			[["2024-03-05T12:00:00Z"], "date", undefined],
			[["5 March 2024"], "date", undefined],
			[["N/A", "5", "6"], "numeric", undefined],
			[["-", "5", "6"], "numeric", undefined],
			[["°C", "5", "6"], "numeric", undefined],
			[["n/a", ""], "numeric", undefined],
			[["1,234.5", "12 %"], "numeric", undefined],
			[["*", ".", "[x]", ":", "1.5"], "numeric", undefined],
			[["*", "", "**"], "categorical", undefined],
			[["sensor-1", "sensor-2"], "categorical", undefined],
			[["192.168.10.1"], "categorical", undefined],
		])
			it(`types ${values} as ${type}`, () => {
				assert.deepEqual(detectColumnTypeAndFormat(values, "."), {
					type,
					dateFormat,
				});
			});
		it("should detect categorical", () => {
			assert.deepEqual(detectColumnTypeAndFormat(["abc"], "."), {
				type: "categorical",
				dateFormat: undefined,
			});
		});
	});
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
	generatePreviewData,
	generateColumnConfigs,
	getPreferredXAxisColumn,
} from "../preview.js";

describe("preview", () => {
	describe("generatePreviewData", () => {
		it("should parse basic CSV", () => {
			const data = generatePreviewData("A,B\n1,2\n3,4", "csv", ",", 1, "#");
			assert.deepEqual(data.headers, ["A", "B"]);
			assert.deepEqual(data.rows, [
				["1", "2"],
				["3", "4"],
			]);
			assert.equal(data.totalRows, 2);
		});
		it("numbers blank column names and repeated ones", () => {
			const data = generatePreviewData("\tv\tv\n0\t1\t2", "csv", "\t", 1, "#");
			assert.deepEqual(data.headers, ["Column 1", "v", "v (2)"]);
		});
		it("reads quoted line breaks and doubled quotes", () => {
			const data = generatePreviewData(
				't,"Temp\n(C)"\n1,"a ""b"""',
				"csv",
				",",
				1,
				"#",
			);
			assert.deepEqual(data.headers, ["t", "Temp (C)"]);
			assert.deepEqual(data.rows, [["1", 'a "b"']]);
		});
		it("samples rows beyond the ones shown", () => {
			const lines = ["n", ...Array.from({ length: 1000 }, (_, i) => String(i))];
			const data = generatePreviewData(lines.join("\n"), "csv", ",", 1, "#", true);
			assert.equal(data.sample.length, 200);
			assert.deepEqual(data.sample?.at(-1), ["995"]);
		});
		it("shows head and tail rows of a complete preview", () => {
			const lines = ["n", ...Array.from({ length: 80 }, (_, i) => String(i))];
			const data = generatePreviewData(lines.join("\n"), "csv", ",", 1, "#");
			assert.equal(data.gapStart, 25);
			assert.equal(data.totalRows, 80);
			assert.deepEqual(data.rows.at(-1), ["79"]);
		});
		it("shows only head rows of a truncated preview", () => {
			const lines = ["n", ...Array.from({ length: 80 }, (_, i) => String(i))];
			const data = generatePreviewData(lines.join("\n"), "csv", ",", 1, "#", true);
			assert.equal(data.gapStart, null);
			assert.equal(data.rows.length, 50);
			assert.deepEqual(data.rows.at(-1), ["49"]);
		});
		it("should parse basic JSON", () => {
			const jsonStr = '[{"A":"1","B":"2"},{"A":"3","B":"4"}]';
			const data = generatePreviewData(jsonStr, "json", ",", 1, "#");
			assert.deepEqual(data.headers, ["A", "B"]);
			assert.deepEqual(data.rows, [
				{ A: "1", B: "2" },
				{ A: "3", B: "4" },
			]);
			assert.equal(data.totalRows, 2);
		});
	});

	describe("generateColumnConfigs", () => {
		it("should auto-detect numeric column", () => {
			const previewData = {
				headers: ["Col1"],
				rows: [["1.23"]],
				skippedLines: [],
				gapStart: null,
				totalRows: 1,
			};
			const configs = generateColumnConfigs(previewData, {}, ".");
			assert.deepEqual(configs, [
				{ index: 0, name: "Col1", type: "numeric", dateFormat: undefined },
			]);
		});
		it("should use overrides", () => {
			const previewData = {
				headers: ["Col1"],
				rows: [["1.23"]],
				skippedLines: [],
				gapStart: null,
				totalRows: 1,
			};
			const configs = generateColumnConfigs(
				previewData,
				{ 0: { type: "categorical" } },
				".",
			);
			assert.deepEqual(configs, [
				{ index: 0, name: "Col1", type: "categorical", dateFormat: undefined },
			]);
		});
		it("should detect the type from the first non-empty value", () => {
			// A gap in the first data row is normal in exported data. Typing the
			// column off that one cell drops it as "ignore", and the series never
			// reaches the chart at all.
			const previewData = {
				headers: ["Col1"],
				rows: [[""], ["1.23"], ["4.56"]],
				skippedLines: [],
				gapStart: null,
				totalRows: 3,
			};
			const configs = generateColumnConfigs(previewData, {}, ".");
			assert.deepEqual(configs, [
				{ index: 0, name: "Col1", type: "numeric", dateFormat: undefined },
			]);
		});
		it("should detect a date format from the first non-empty value", () => {
			const previewData = {
				headers: ["Datum"],
				rows: [[""], ["01.02.2026"]],
				skippedLines: [],
				gapStart: null,
				totalRows: 2,
			};
			const configs = generateColumnConfigs(previewData, {}, ".");
			assert.deepEqual(configs, [
				{ index: 0, name: "Datum", type: "date", dateFormat: "DD.MM.YYYY" },
			]);
		});
		it("should ignore a column that is empty in every sampled row", () => {
			const previewData = {
				headers: ["Col1"],
				rows: [[""], [""], [""]],
				skippedLines: [],
				gapStart: null,
				totalRows: 3,
			};
			const configs = generateColumnConfigs(previewData, {}, ".");
			assert.deepEqual(configs, [
				{ index: 0, name: "Col1", type: "ignore", dateFormat: undefined },
			]);
		});
	});

	describe("getPreferredXAxisColumn", () => {
		const suggest = (csv, { chosen = null, tail } = {}) => {
			const data = generatePreviewData(
				csv,
				"csv",
				",",
				1,
				"#",
				tail !== undefined,
				tail,
			);
			const configs = generateColumnConfigs(data, {}, ".");
			return getPreferredXAxisColumn(configs, chosen, data);
		};

		for (const [name, csv, expected, options] of [
			[
				"the chosen column",
				"a,Date\n1,2024-01-01\n2,2024-01-02",
				"a",
				{ chosen: "a" },
			],
			["the first dates", "a,Date\n1,2024-01-01\n2,2024-01-02", "Date"],
			["the first column", "a,b\n1,2\n2,3", "a"],
			["one that varies", "Source,Region,v\nS,North,1\nS,South,2", "Region"],
			[
				"years",
				"Source,Region,Berichtsjahr,v\nS,N,2020,1\nS,S,2021,2",
				"Berichtsjahr",
			],
			["no single year", "Region,Year,v\nN,2020,1\nS,2020,2", "Region"],
			["no ages", "Region,Age (years),v\nN,20,1\nS,30,2", "Region"],
			[
				"no single date",
				"Region,Exported,v\nN,2024-01-01,1\nS,2024-01-01,2",
				"Region",
			],
			["something in a single row", "a,b\n1,2", "a"],
			[
				"one that varies later on",
				"Quarter,Region\nQ1,N\nQ1,S",
				"Quarter",
				{ tail: "Q4,N\nQ4,S" },
			],
			[
				"none the same to the end",
				"Source,Region\nS,N\nS,S",
				"Region",
				{ tail: "S,W\nS,E\nNote: x," },
			],
			[
				"the first if the end is unknown",
				"Source,Region\nS,N\nS,S",
				"Source",
				{ tail: "" },
			],
		])
			it(`takes ${name}`, () => assert.equal(suggest(csv, options), expected));
	});
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
	columnKind,
	csvChunks,
	csvFileName,
	datasetCsvTable,
	escapeTextCell,
	formatIsoDate,
	makeCellFormatter,
	selectRowsInRange,
	UTF8_BOM,
	visibleCsvTables,
} from "../csv-export.js";
import { processRawColumn } from "../data-processing.js";

const toCsvString = (table, options) => [...csvChunks(table, options)].join("");

/** A number as its cell in the file. */
const formatStoredNumber = (rel, refPoint) =>
	toCsvString(
		{
			headers: ["n"],
			columns: [{ data: new Float32Array([rel]), refPoint }],
			rows: 1,
		},
		{ bom: false },
	)
		.trim()
		.split("\r\n")[1];

const col = (values, extra = {}) => {
	const { data, refPoint, bounds } = processRawColumn(values);
	return { isFloat64: false, refPoint, bounds, data, ...extra };
};

describe("escapeTextCell", () => {
	it("leaves plain text alone", () => {
		assert.equal(escapeTextCell("Temperature (°C)"), "Temperature (°C)");
	});

	it("quotes delimiters, quotes and line breaks per RFC 4180", () => {
		assert.equal(escapeTextCell("a,b"), '"a,b"');
		assert.equal(escapeTextCell('say "hi"'), '"say ""hi"""');
		assert.equal(escapeTextCell("two\nlines"), '"two\nlines"');
		assert.equal(escapeTextCell("cr\rlf"), '"cr\rlf"');
	});

	it("quotes for the delimiter in use", () => {
		assert.equal(escapeTextCell("a,b", "\t"), "a,b");
		assert.equal(escapeTextCell("a\tb", "\t"), '"a\tb"');
	});

	for (const text of ["=SUM(A1)", "+1", "-2+3", "@cmd", "\tx", "\rx"])
		it(`defuses formula trigger ${text}`, () => {
			assert.match(escapeTextCell(text).replace(/^"/, ""), /^'/);
		});

	it("guards and then quotes when both apply", () => {
		assert.equal(escapeTextCell('=HYPERLINK("x",1)'), '"\'=HYPERLINK(""x"",1)"');
	});
});

describe("a number in the file", () => {
	it("prints the shortest decimal for Float32 data, not float64 noise", () => {
		const rel = Math.fround(15.234567);
		assert.equal(String(rel), "15.234566688537598");
		assert.equal(formatStoredNumber(rel, 0), "15.234567");
		assert.equal(formatStoredNumber(Math.fround(0.1), 0), "0.1");
	});

	it("adds the refPoint back", () => {
		assert.equal(formatStoredNumber(Math.fround(0.5), 100000.123), "100000.623");
		// The reference row itself is the exact original float64.
		assert.equal(
			formatStoredNumber(0, 0.30000000000000004),
			"0.30000000000000004",
		);
		assert.equal(formatStoredNumber(0, 1234.5678), "1234.5678");
	});

	it("keeps negative numbers numeric (no injection prefix)", () => {
		assert.equal(formatStoredNumber(Math.fround(-1.5), 0), "-1.5");
		assert.equal(formatStoredNumber(Math.fround(-0.05), 0), "-0.05");
	});

	it("handles integers and extreme magnitudes", () => {
		assert.equal(formatStoredNumber(42, 0), "42");
		const tiny = Math.fround(1e-30);
		assert.equal(Math.fround(Number(formatStoredNumber(tiny, 0))), tiny);
		const huge = Math.fround(3e25);
		assert.equal(Math.fround(Number(formatStoredNumber(huge, 0))), huge);
	});

	it("round-trips through the importer's own refPoint/Float32 path", () => {
		let seed = 12345;
		const rand = () => {
			seed = (seed * 1103515245 + 12345) % 2147483648;
			return seed / 2147483648;
		};
		for (const scale of [1e-6, 1, 1000, 1e7]) {
			const values = Array.from(
				{ length: 500 },
				() => (rand() - 0.3) * scale + scale * 3.7,
			);
			const c = col(values);
			const fmt = makeCellFormatter(c);
			const text = Array.from(c.data, (v) => fmt(v));
			const back = processRawColumn(text.map(Number));
			assert.equal(back.refPoint, c.refPoint);
			assert.deepEqual(Array.from(back.data), Array.from(c.data));
			// And no gratuitous digits: Float32 carries < 10 significant ones
			// relative to the refPoint row.
			for (const s of text.slice(1)) {
				assert.ok(s.replace(/[-.]/g, "").replace(/^0+/, "").length < 17);
			}
		}
	});
});

describe("formatIsoDate", () => {
	it("formats epoch seconds as UTC ISO 8601", () => {
		assert.equal(formatIsoDate(0), "1970-01-01T00:00:00.000Z");
		assert.equal(formatIsoDate(1700000000.25), "2023-11-14T22:13:20.250Z");
	});

	it("rounds a float residue to the nearest millisecond", () => {
		assert.equal(formatIsoDate(1.0009999999), "1970-01-01T00:00:01.001Z");
	});

	it("returns null outside Date's range", () => {
		assert.equal(formatIsoDate(1e20), null);
		assert.equal(formatIsoDate(Number.NaN), null);
	});
});

describe("makeCellFormatter", () => {
	it("reconstructs date columns from Float32 + refPoint as ISO strings", () => {
		const c = col([1700000000, 1700000060, Number.NaN], { isFloat64: true });
		assert.equal(columnKind(c), "date");
		const fmt = makeCellFormatter(c);
		assert.deepEqual(Array.from(c.data, fmt), [
			"2023-11-14T22:13:20.000Z",
			"2023-11-14T22:14:20.000Z",
			"",
		]);
	});

	it("writes category labels as guarded text", () => {
		const c = col([0, 1, 2], { categoryLabels: ["a,b", "=evil()", "plain"] });
		const fmt = makeCellFormatter(c);
		assert.deepEqual(Array.from(c.data, fmt), ['"a,b"', "'=evil()", "plain"]);
	});

	it("writes NaN and infinities as empty cells", () => {
		const fmt = makeCellFormatter(col([1, 2]));
		assert.equal(fmt(Number.NaN), "");
		assert.equal(fmt(Number.POSITIVE_INFINITY), "");
	});
});

const dataset = () => ({
	id: "ds-1",
	name: "Sensors.csv",
	columns: ["time", "temp, °C", "=calc"],
	rowCount: 4,
	xAxisColumn: "time",
	xAxisId: "axis-1",
	data: [
		col([10, 11, 12, 13]),
		col([-1.5, Number.NaN, 2.25, 3]),
		{ ...col([1, 2, 3, 4]), formula: "[time] * 2" },
	],
});

describe("toCsvString", () => {
	it("writes BOM, guarded and quoted headers, CRLF rows and empty NaN cells", () => {
		const csv = toCsvString(datasetCsvTable(dataset()));
		assert.equal(csv.startsWith(UTF8_BOM), true);
		assert.equal(
			csv.slice(1),
			[
				`time,"temp, °C",'=calc`,
				"10,-1.5,1",
				"11,,2",
				"12,2.25,3",
				"13,3,4",
				"",
			].join("\r\n"),
		);
	});

	it("can omit the BOM and use another delimiter", () => {
		const csv = toCsvString(datasetCsvTable(dataset()), {
			bom: false,
			delimiter: "\t",
		});
		assert.equal(csv.split("\r\n")[0], "time\ttemp, °C\t'=calc");
	});

	it("yields the same text however it is chunked", () => {
		const table = datasetCsvTable(dataset());
		const chunks = [...csvChunks(table, { rowsPerChunk: 1 })];
		assert.equal(chunks.length, 5);
		assert.equal(chunks.join(""), toCsvString(table));
	});
});

describe("datasetCsvTable", () => {
	it("includes calculated columns", () => {
		const table = datasetCsvTable(dataset());
		assert.deepEqual(table.headers, ["time", "temp, °C", "=calc"]);
		assert.equal(table.columns.length, 3);
		assert.equal(table.rows, 4);
	});
});

describe("selectRowsInRange", () => {
	it("compares world x (data + refPoint), inclusive, unsorted, skipping NaN", () => {
		const x = col([1000, 1003, 1001, Number.NaN, 1005, 1002]);
		assert.equal(x.refPoint, 1000);
		assert.deepEqual(Array.from(selectRowsInRange(x, 1001, 1003)), [1, 2, 5]);
		assert.equal(selectRowsInRange(x, 2000, 3000).length, 0);
	});
});

describe("visibleCsvTables", () => {
	const xAxes = [
		{
			id: "axis-1",
			name: "",
			min: 11,
			max: 12,
			showGrid: true,
			xMode: "numeric",
		},
	];
	const s = (id, yColumn, extra = {}) => ({
		id,
		sourceId: "ds-1",
		name: id,
		yColumn,
		yAxisId: "axis-1",
		hidden: false,
		...extra,
	});

	it("emits the x column then each plotted column once, rows in range", () => {
		const [t] = visibleCsvTables({
			series: [s("a", "=calc"), s("b", "temp, °C"), s("c", "=calc")],
			datasets: [dataset()],
			xAxes,
		});
		assert.deepEqual(t.table.headers, ["time", "=calc", "temp, °C"]);
		assert.deepEqual(Array.from(t.table.rows), [1, 2]);
		assert.equal(
			toCsvString(t.table, { bom: false }),
			'time,\'=calc,"temp, °C"\r\n11,2,\r\n12,3,2.25\r\n',
		);
	});

	it("skips datasets without a visible series", () => {
		assert.deepEqual(
			visibleCsvTables({
				series: [s("a", "temp, °C", { hidden: true })],
				datasets: [dataset()],
				xAxes,
			}),
			[],
		);
	});

	it("keeps a dataset whose only series plots the x column", () => {
		const [t] = visibleCsvTables({
			series: [s("a", "time")],
			datasets: [dataset()],
			xAxes,
		});
		assert.deepEqual(t.table.headers, ["time"]);
	});
});

describe("csvFileName", () => {
	it("drops the source extension and path-hostile characters", () => {
		assert.equal(csvFileName("Sensors.csv"), "Sensors.csv");
		assert.equal(csvFileName("Prices.ods"), "Prices.csv");
		assert.equal(csvFileName("log.txt (group A)"), "log.txt (group A).csv");
		assert.equal(csvFileName("a/b:c.xlsx", "-visible"), "a_b_c-visible.csv");
		assert.equal(csvFileName("   "), "dataset.csv");
	});
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { COLOR_PALETTE } from "../../themes.js";

import {
	buildSeriesConfig,
	buildSeriesForColumns,
	columnsToPlot,
	isDenseSeries,
	pickYAxisId,
	pickSharedXAxisId,
	pickYAxisIdForColumn,
} from "../series.js";

describe("buildSeriesConfig", () => {
	it("returns a SeriesConfig with correct fields", () => {
		const s = buildSeriesConfig("A: Temperature", "ds-1", 0);
		assert.equal(s.sourceId, "ds-1");
		assert.equal(s.yColumn, "A: Temperature");
		assert.equal(s.name, "A: Temperature");
		assert.equal(s.yAxisId, "axis-1");
		assert.equal(s.lineColor, COLOR_PALETTE[0]);
		assert.equal(s.pointColor, COLOR_PALETTE[0]);
		assert.equal(s.lineStyle, "solid");
		assert.equal(s.pointStyle, "circle");
		assert.equal(s.hidden, false);
		assert.equal(typeof s.id, "string");
		assert.ok(s.id.length > 0);
	});

	it("cycles color palette by existingSeriesCount", () => {
		const s0 = buildSeriesConfig("Col", "ds-1", 0);
		const s1 = buildSeriesConfig("Col", "ds-1", 1);
		assert.equal(s0.lineColor, COLOR_PALETTE[0]);
		assert.equal(s1.lineColor, COLOR_PALETTE[1]);
	});

	it("uses the given y axis", () => {
		assert.equal(buildSeriesConfig("Col", "ds-1", 3).yAxisId, "axis-1");
		assert.equal(
			buildSeriesConfig("Col", "ds-1", 3, false, { yAxisId: "axis-7" }).yAxisId,
			"axis-7",
		);
	});

	it("drops markers on dense series but keeps the dash cycle", () => {
		const sparse = buildSeriesConfig("Col", "ds-1", 0, false, {
			pointCount: 400,
		});
		const dense = buildSeriesConfig("Col", "ds-1", 1, false, {
			pointCount: 2000,
		});
		assert.equal(sparse.pointStyle, "circle");
		assert.equal(dense.pointStyle, "none");
		assert.equal(dense.lineStyle, "dashed");
	});

	it("keeps markers on a dense categorical series, which has no line", () => {
		const s = buildSeriesConfig("Col", "ds-1", 3, true, { pointCount: 5000 });
		assert.equal(s.lineStyle, "none");
		assert.notEqual(s.pointStyle, "none");
	});

	it("distinguishes the first twelve series without relying on colour", () => {
		// Colour alone is not a usable cue: cobalt and violet sit at ΔE 6.4
		// under deuteranopia, teal and cyan at ΔE 4.3 under tritanopia. Shape
		// has to carry the identity too, so every one of the twelve
		// combinations of line style and point style must be distinct before
		// any of them repeats.
		const shapes = Array.from({ length: 12 }, (_, i) => {
			const s = buildSeriesConfig("Col", "ds-1", i);
			return `${s.lineStyle}/${s.pointStyle}`;
		});
		assert.equal(new Set(shapes).size, 12);
	});

	it("keeps a categorical series line-free while still varying its points", () => {
		const s = buildSeriesConfig("Col", "ds-1", 1, true);
		assert.equal(s.lineStyle, "none");
		assert.notEqual(
			s.pointStyle,
			buildSeriesConfig("Col", "ds-1", 0, true).pointStyle,
		);
	});
});

describe("isDenseSeries", () => {
	it("flags more than one point per 3px of a nominal 1500px plot", () => {
		assert.equal(isDenseSeries(500), false);
		assert.equal(isDenseSeries(501), true);
	});
});

const axes = (ranges) =>
	ranges.map(([min, max], i) => ({ id: `axis-${i + 1}`, min, max }));
const on = (...ids) => ids.map((n) => ({ yAxisId: `axis-${n}` }));

describe("pickYAxisId", () => {
	it("takes the first unused slot, filling gaps", () => {
		assert.equal(pickYAxisId([], []), "axis-1");
		// The demo puts two series on axis-1 and leaves axis-4 free.
		assert.equal(pickYAxisId(on(1, 1, 2, 3), []), "axis-4");
		assert.equal(pickYAxisId(on(1, 3), []), "axis-2");
	});

	it("reuses the axis whose range best overlaps the data once all are used", () => {
		const yAxes = axes([
			[0, 100],
			[0, 10],
			[990, 1030],
			[-5, 5],
			[0, 1],
			[0, 2],
			[0, 3],
			[0, 4],
			[0, 5],
		]);
		const all = on(1, 2, 3, 4, 5, 6, 7, 8, 9);
		assert.equal(pickYAxisId(all, yAxes, { min: 1000, max: 1020 }), "axis-3");
		assert.equal(pickYAxisId(all, yAxes, { min: 10, max: 90 }), "axis-1");
	});

	it("falls back to the least-crowded axis when nothing overlaps", () => {
		const yAxes = axes(Array.from({ length: 9 }, () => [0, 1]));
		const crowded = on(1, 1, 2, 2, 3, 4, 5, 6, 7, 8, 9, 9);
		assert.equal(pickYAxisId(crowded, yAxes, { min: 50, max: 60 }), "axis-3");
		assert.equal(pickYAxisId(crowded, yAxes), "axis-3");
	});
});

describe("buildSeriesForColumns", () => {
	const col = (min, max, extra = {}) => ({
		isFloat64: false,
		refPoint: 0,
		bounds: { min, max },
		data: new Float32Array(0),
		...extra,
	});
	const ds = (cols, rowCount = 100) => ({
		id: "ds-1",
		columns: Object.keys(cols),
		data: Object.values(cols),
		rowCount,
	});

	it("puts overlapping columns of similar span on one axis", () => {
		const d = ds({
			TempMin: col(10, 20),
			TempMax: col(15, 30),
			Pressure: col(990, 1030),
			Setpoint: col(18, 18),
		});
		const out = buildSeriesForColumns(d, d.columns, [], []);
		assert.deepEqual(
			out.map((s) => s.yAxisId),
			["axis-1", "axis-1", "axis-2", "axis-1"],
		);
	});

	it("keeps ranges an order of magnitude apart in span on separate axes", () => {
		const d = ds({ Small: col(0, 1), Large: col(0, 50) });
		const out = buildSeriesForColumns(d, d.columns, [], []);
		assert.deepEqual(
			out.map((s) => s.yAxisId),
			["axis-1", "axis-2"],
		);
	});

	it("never shares an axis between categorical columns", () => {
		const d = ds({
			A: col(0, 2, { categoryLabels: ["a", "b", "c"] }),
			B: col(0, 2, { categoryLabels: ["x", "y", "z"] }),
		});
		const out = buildSeriesForColumns(d, d.columns, [], []);
		assert.deepEqual(
			out.map((s) => s.yAxisId),
			["axis-1", "axis-2"],
		);
	});

	it("continues after existing series and their axes", () => {
		const existing = [
			{ ...buildSeriesConfig("X", "ds-0", 0), yAxisId: "axis-1" },
			{ ...buildSeriesConfig("Y", "ds-0", 1), yAxisId: "axis-3" },
		];
		const d = ds({ P: col(990, 1030) }, 2000);
		const [s] = buildSeriesForColumns(d, d.columns, existing, []);
		assert.equal(s.yAxisId, "axis-2");
		assert.equal(s.lineColor, COLOR_PALETTE[2]);
		assert.equal(s.pointStyle, "none");
	});
});

describe("columnsToPlot", () => {
	const column = (min, max, more) => ({ bounds: { min, max }, ...more });
	const pick = (columns, count = 4) =>
		columnsToPlot(
			{
				columns: Object.keys(columns),
				data: Object.values(columns),
				xAxisColumn: "x",
			},
			count,
		);
	const x = column(0, 9);
	const text = column(0, 2, { categoryLabels: ["a", "b", "c"] });
	const date = column(1e9, 2e9, { isFloat64: true });

	it("takes numbers first, then text and dates, in their order", () => {
		assert.deepEqual(pick({ text, date, a: column(0, 1), x, b: column(5, 6) }), [
			"a",
			"b",
			"text",
			"date",
		]);
	});

	it("takes no more than asked for", () => {
		assert.deepEqual(pick({ x, text, a: column(0, 1), b: column(5, 6) }, 2), [
			"a",
			"b",
		]);
	});

	it("leaves out what is the same in every row, or missing", () => {
		const label = column(0, 0, { categoryLabels: ["a"] });
		const empty = column(Infinity, -Infinity);
		assert.deepEqual(pick({ x, code: column(7, 7), label, empty, text }), [
			"text",
		]);
	});

	it("takes the same in every row if there is nothing else", () => {
		assert.deepEqual(pick({ x, code: column(7, 7) }), ["code"]);
	});
});

describe("pickYAxisIdForColumn", () => {
	const col = (min, max, extra = {}) => ({
		isFloat64: false,
		refPoint: 0,
		bounds: { min, max },
		data: new Float32Array(0),
		...extra,
	});
	const dataset = (id, cols) => ({
		id,
		name: id,
		columns: Object.keys(cols),
		data: Object.values(cols),
		rowCount: 10,
		xAxisColumn: "",
	});
	const series = (yColumn, yAxisId, sourceId = "ds-1") => ({
		...buildSeriesConfig(yColumn, sourceId, 0),
		yAxisId,
	});

	const ds = dataset("ds-1", {
		TempMin: col(10, 20),
		Pressure: col(990, 1030),
		Mode: col(0, 2, { categoryLabels: ["a", "b", "c"] }),
		Low: col(0, 1),
		High: col(100, 101),
	});

	it("puts a column on the in-use axis whose data range is similar", () => {
		// TempMax next to TempMin: overlapping, spans within 10x.
		const existing = [series("Pressure", "axis-1"), series("TempMin", "axis-2")];
		assert.equal(
			pickYAxisIdForColumn([ds], existing, [], { bounds: { min: 15, max: 30 } }),
			"axis-2",
		);
	});

	it("keeps a column with values <= 0 off a similar log axis", () => {
		const existing = [series("TempMin", "axis-2")];
		const logY = [{ id: "axis-2", min: 1, max: 100, scale: "log" }];
		const withZero = { bounds: { min: 0, max: 30 } };
		assert.notEqual(
			pickYAxisIdForColumn([ds], existing, logY, withZero),
			"axis-2",
		);
		// Strictly positive data may still share it.
		assert.equal(
			pickYAxisIdForColumn([ds], existing, logY, { bounds: { min: 15, max: 30 } }),
			"axis-2",
		);
	});

	it("unites the ranges of every series on an axis", () => {
		// 40..60 overlaps neither Low nor High alone, only their union.
		const existing = [series("Low", "axis-3"), series("High", "axis-3")];
		assert.equal(
			pickYAxisIdForColumn([ds], existing, [], { bounds: { min: 40, max: 60 } }),
			"axis-3",
		);
	});

	it("prefers the axis that overlaps the column most", () => {
		const other = dataset("ds-2", { A: col(0, 16), B: col(12, 30) });
		const existing = [
			series("A", "axis-1", "ds-2"),
			series("B", "axis-2", "ds-2"),
		];
		assert.equal(
			pickYAxisIdForColumn([ds, other], existing, [], {
				bounds: { min: 14, max: 24 },
			}),
			"axis-2",
		);
	});

	it("opens a new axis when no in-use range is similar", () => {
		const existing = [series("Pressure", "axis-1")];
		assert.equal(
			pickYAxisIdForColumn([ds], existing, [], { bounds: { min: 10, max: 20 } }),
			"axis-2",
		);
	});

	it("never shares an axis with or for categorical data", () => {
		const existing = [series("Mode", "axis-1"), series("TempMin", "axis-2")];
		assert.equal(
			pickYAxisIdForColumn([ds], existing, [], { bounds: { min: 0, max: 2 } }),
			"axis-3",
		);
		assert.equal(
			pickYAxisIdForColumn([ds], existing, [], {
				bounds: { min: 10, max: 20 },
				categorical: true,
			}),
			"axis-3",
		);
	});

	it("skips series whose column or dataset is gone, and boundless columns", () => {
		const existing = [
			series("Missing", "axis-1"),
			series("TempMin", "axis-2", "ds-gone"),
		];
		assert.equal(
			pickYAxisIdForColumn([ds], existing, [], { bounds: { min: 10, max: 20 } }),
			"axis-3",
		);
		assert.equal(
			pickYAxisIdForColumn([ds], [series("TempMin", "axis-1")], [], {
				bounds: { min: Number.POSITIVE_INFINITY, max: Number.NEGATIVE_INFINITY },
			}),
			"axis-2",
		);
	});
});

describe("pickSharedXAxisId", () => {
	const col = (min, max, extra = {}) => ({
		isFloat64: false,
		refPoint: 0,
		bounds: { min, max },
		data: new Float32Array(0),
		...extra,
	});
	const date = (min, max) => col(min, max, { isFloat64: true });
	const dataset = (id, xAxisId, x) => ({
		id,
		name: id,
		columns: ["x", "y"],
		data: [x, col(0, 1)],
		rowCount: 10,
		xAxisColumn: "x",
		xAxisId,
	});
	const xAxes = Array.from({ length: 9 }, (_, i) => ({ id: `axis-${i + 1}` }));
	const DAY = 86_400_000;

	it("joins an in-use axis of the same kind over a similar range", () => {
		const a = dataset("a", "axis-1", date(0, 10 * DAY));
		assert.equal(
			pickSharedXAxisId([a], xAxes, date(5 * DAY, 12 * DAY)),
			"axis-1",
		);
		const n = dataset("n", "axis-2", col(0, 100));
		assert.equal(pickSharedXAxisId([a, n], xAxes, col(20, 150)), "axis-2");
	});

	it("keeps dates and numbers apart, and never shares categories", () => {
		const a = dataset("a", "axis-1", col(0, 100));
		assert.equal(pickSharedXAxisId([a], xAxes, date(0, 100)), undefined);
		const cat = { categoryLabels: ["a", "b"] };
		const c = dataset("c", "axis-2", col(0, 1, cat));
		assert.equal(pickSharedXAxisId([c], xAxes, col(0, 1, cat)), undefined);
	});

	it("does not share disjoint or very differently sized ranges", () => {
		const a = dataset("a", "axis-1", col(0, 100));
		assert.equal(pickSharedXAxisId([a], xAxes, col(200, 300)), undefined);
		assert.equal(pickSharedXAxisId([a], xAxes, col(0, 5)), undefined);
	});

	it("skips an axis that also carries another kind of column", () => {
		const a = dataset("a", "axis-1", col(0, 100));
		const b = dataset("b", "axis-1", date(0, 100));
		assert.equal(pickSharedXAxisId([a, b], xAxes, col(0, 100)), undefined);
	});

	it("keeps a column with values <= 0 off a log axis", () => {
		const a = dataset("a", "axis-1", col(1, 100));
		const logX = [{ id: "axis-1", scale: "log" }];
		assert.equal(pickSharedXAxisId([a], logX, col(0, 100)), undefined);
		assert.equal(pickSharedXAxisId([a], logX, col(2, 100)), "axis-1");
	});

	it("prefers the axis that overlaps the column most", () => {
		const a = dataset("a", "axis-1", col(0, 16));
		const b = dataset("b", "axis-2", col(12, 30));
		assert.equal(pickSharedXAxisId([a, b], xAxes, col(14, 24)), "axis-2");
	});
});

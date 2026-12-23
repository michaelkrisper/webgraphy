import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { buildSeriesMetadata, buildXAxisNames } from "../seriesMetadata.js";

const col = (values) => ({
	isFloat64: false,
	refPoint: 0,
	bounds: { min: Math.min(...values), max: Math.max(...values) },
	data: new Float32Array(values),
});

const dataset = (id, over = {}) => ({
	id,
	name: id,
	columns: ["t", "a", "b"],
	data: [col([0, 1, 2]), col([3, 4, 5]), col([6, 7, 8])],
	rowCount: 3,
	xAxisColumn: "t",
	xAxisId: "axis-1",
	...over,
});

const series = (id, over = {}) => ({
	id,
	sourceId: "d1",
	name: id,
	yColumn: "a",
	yAxisId: "axis-1",
	pointStyle: "none",
	pointColor: "#000",
	lineStyle: "solid",
	lineColor: "#000",
	...over,
});

const xAxes = ["axis-1", "axis-2"].map((id) => ({
	id,
	name: id,
	min: 0,
	max: 1,
	showGrid: false,
	xMode: "numeric",
}));
const yAxes = ["axis-1", "axis-2"].map((id) => ({
	id,
	name: id,
	min: 0,
	max: 1,
	position: "left",
	color: "#000",
	showGrid: false,
}));

describe("buildSeriesMetadata", () => {
	it("resolves dataset, axes and columns of each visible series", () => {
		const d1 = dataset("d1", { xAxisId: "axis-2" });
		const [m] = buildSeriesMetadata(
			[series("s", { yColumn: "b", yAxisId: "axis-2" })],
			[d1],
			xAxes,
			yAxes,
		);
		assert.equal(m.ds, d1);
		assert.equal(m.axis, yAxes[1]);
		assert.equal(m.xAxis, xAxes[1]);
		assert.deepEqual([m.xIdx, m.yIdx], [0, 2]);
		assert.equal(m.xCol, d1.data[0]);
		assert.equal(m.yCol, d1.data[2]);
	});

	it("uses the default x axis when the dataset has none", () => {
		const [m] = buildSeriesMetadata(
			[series("s")],
			[dataset("d1", { xAxisId: "" })],
			xAxes,
			yAxes,
		);
		assert.equal(m.xAxis, xAxes[0]);
	});

	it("matches prefixed column names like the rest of the app", () => {
		const d1 = dataset("d1", { columns: ["t", "file: a", "b"] });
		const [m] = buildSeriesMetadata([series("s")], [d1], xAxes, yAxes);
		assert.equal(m.yIdx, 1);
	});

	it("skips hidden series and anything that does not resolve", () => {
		const d1 = dataset("d1");
		const out = buildSeriesMetadata(
			[
				series("hidden", { hidden: true }),
				series("no-dataset", { sourceId: "missing" }),
				series("no-axis", { yAxisId: "axis-7" }),
				series("no-column", { yColumn: "zzz" }),
				series("ok"),
			],
			[d1],
			xAxes,
			yAxes,
		);
		assert.deepEqual(
			out.map((m) => m.series.id),
			["ok"],
		);
	});
});

describe("buildXAxisNames", () => {
	it("joins distinct x column names per axis", () => {
		assert.deepEqual(
			buildXAxisNames([
				dataset("d1", { xAxisColumn: "time" }),
				dataset("d2", { xAxisColumn: "time" }),
				dataset("d3", { xAxisColumn: "date" }),
				dataset("d4", { xAxisColumn: "x", xAxisId: "axis-2" }),
				dataset("d5", { xAxisColumn: "t", xAxisId: "" }),
			]),
			{ "axis-1": "time / date / t", "axis-2": "x" },
		);
	});
});

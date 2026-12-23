import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { near } from "../../../__tests__/assertions.js";

import { buildStatsRows, visibleColumnStats } from "../visibleStats.js";

const f32 = (v) => Float32Array.from(v);

/** Reference: two-pass sample statistics in float64. */
function reference(values) {
	const n = values.length;
	const mean = values.reduce((s, v) => s + v, 0) / n;
	const variance =
		n > 1 ? values.reduce((s, v) => s + (v - mean) ** 2, 0) / (n - 1) : 0;
	return {
		n,
		min: Math.min(...values),
		max: Math.max(...values),
		mean,
		std: Math.sqrt(variance),
	};
}

describe("visibleColumnStats", () => {
	it("covers only the samples inside the x range (sorted x)", () => {
		const x = f32([0, 1, 2, 3, 4, 5]);
		const y = f32([10, 2, 4, 4, 6, 100]);
		const s = visibleColumnStats(x, 0, y, 0, 1, 4);
		const ref = reference([2, 4, 4, 6]);
		assert.equal(s?.n, 4);
		assert.equal(s?.min, 2);
		assert.equal(s?.max, 6);
		near(s?.mean, ref.mean, 12);
		near(s?.std, ref.std, 12);
	});

	it("scans unsorted x linearly", () => {
		const x = f32([5, 1, 3, 0, 2]);
		const y = f32([50, 10, 30, 0, 20]);
		const s = visibleColumnStats(x, 0, y, 0, 1, 3);
		assert.partialDeepStrictEqual(s, { n: 3, min: 10, max: 30, mean: 20 });
		near(s?.std, 10, 12);
	});

	it("skips NaN y values and NaN x positions", () => {
		const x = f32([0, 1, Number.NaN, 3]);
		const y = f32([1, Number.NaN, 100, 3]);
		const s = visibleColumnStats(x, 0, y, 0, 0, 3);
		assert.partialDeepStrictEqual(s, { n: 2, min: 1, max: 3, mean: 2 });
	});

	it("keeps the precision of offset (refPoint) columns", () => {
		// Float32 cannot hold 1.7e9 + 0.25 steps; the offsets can.
		const refX = 1_700_000_000;
		const refY = 1_000_000_000;
		const x = f32([0, 10, 20, 30]);
		const y = f32([0.25, 0.5, 0.75, 1]);
		const s = visibleColumnStats(x, refX, y, refY, refX + 10, refX + 30);
		assert.equal(s?.n, 3);
		assert.equal(s?.min, refY + 0.5);
		assert.equal(s?.max, refY + 1);
		assert.equal(s?.mean, refY + 0.75);
		near(s?.std, 0.25, 12);
	});

	it("counts only positive values on a log y axis", () => {
		const x = f32([1, 10, 100, 1000]);
		const y = f32([-1, 0, 10, 1000]);
		assert.partialDeepStrictEqual(visibleColumnStats(x, 0, y, 0, 1, 1000, true), {
			n: 2,
			min: 10,
			max: 1000,
		});
		assert.equal(visibleColumnStats(x, 0, y, 0, 1, 1000)?.n, 4);
	});

	it("respects a log x range given in data units", () => {
		const x = f32([1, 10, 100, 1000]);
		const y = f32([1, 2, 3, 4]);
		assert.partialDeepStrictEqual(visibleColumnStats(x, 0, y, 0, 5, 200), {
			n: 2,
			min: 2,
			max: 3,
		});
	});

	it("returns null when nothing is visible, and std 0 for one sample", () => {
		const x = f32([0, 1, 2]);
		const y = f32([5, 6, 7]);
		assert.equal(visibleColumnStats(x, 0, y, 0, 10, 20), null);
		assert.partialDeepStrictEqual(visibleColumnStats(x, 0, y, 0, 1, 1), {
			n: 1,
			std: 0,
		});
	});
});

describe("buildStatsRows", () => {
	const ds = {
		id: "ds-1",
		xAxisId: "axis-1",
		xAxisColumn: "t",
		columns: ["t", "v", "c"],
		data: [
			{ data: f32([0, 1, 2, 3]), refPoint: 0 },
			{ data: f32([1, 2, 3, 4]), refPoint: 0 },
			{ data: f32([0, 1, 0, 1]), refPoint: 0, categoryLabels: ["lo", "hi"] },
		],
	};
	const s = (id, yColumn, hidden = false) => ({
		id,
		sourceId: "ds-1",
		yColumn,
		name: id,
		yAxisId: "axis-1",
		lineColor: "#f00",
		lineStyle: "solid",
		hidden,
	});
	const xAxes = [{ id: "axis-1", min: 1, max: 2 }];
	const yAxes = [{ id: "axis-1", min: 0, max: 10 }];

	it("lists visible series over their x axis range", () => {
		const rows = buildStatsRows(
			[s("v", "v"), s("hidden", "v", true), s("cat", "c")],
			[ds],
			xAxes,
			yAxes,
		);
		assert.deepEqual(
			rows.map((r) => r.seriesId),
			["v", "cat"],
		);
		assert.partialDeepStrictEqual(rows[0].stats, {
			n: 2,
			min: 2,
			max: 3,
			mean: 2.5,
		});
		assert.equal(rows[0].categorical, false);
		assert.equal(rows[1].categorical, true);
	});
});

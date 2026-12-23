import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { computeXAxesMetrics, getXAxisRowMetrics } from "../xAxisMetrics.js";

describe("getXAxisRowMetrics", () => {
	it("returns the taller layout for date axes (room for the secondary row)", () => {
		assert.deepEqual(getXAxisRowMetrics("date"), {
			height: 70,
			labelBottom: 22,
			secLabelBottom: 40,
			titleBottom: 60,
		});
	});

	it("returns the compact layout for numeric axes", () => {
		assert.deepEqual(getXAxisRowMetrics("numeric"), {
			height: 50,
			labelBottom: 26,
			secLabelBottom: 0,
			titleBottom: 40,
		});
	});

	it("treats categorical axes like numeric (no secondary row)", () => {
		assert.deepEqual(
			getXAxisRowMetrics("categorical"),
			getXAxisRowMetrics("numeric"),
		);
	});
});

describe("computeXAxesMetrics", () => {
	it("returns an empty array when there are no axes", () => {
		assert.deepEqual(computeXAxesMetrics([]), []);
	});

	it("places the first axis flush against the plot (offset 0)", () => {
		const [m] = computeXAxesMetrics([{ id: "X", xMode: "numeric" }]);
		assert.equal(m.id, "X");
		assert.equal(m.cumulativeOffset, 0);
		assert.equal(m.height, 50);
	});

	it("stacks each axis by its preceding heights", () => {
		const result = computeXAxesMetrics([
			{ id: "A", xMode: "date" }, // height 70
			{ id: "B", xMode: "numeric" }, // height 50
			{ id: "C", xMode: "categorical" }, // height 50
		]);
		assert.deepEqual(
			result.map((m) => m.cumulativeOffset),
			[0, 70, 120],
		);
		assert.deepEqual(
			result.map((m) => m.id),
			["A", "B", "C"],
		);
	});

	it("preserves the per-axis label baselines from getXAxisRowMetrics", () => {
		const [date, num] = computeXAxesMetrics([
			{ id: "A", xMode: "date" },
			{ id: "B", xMode: "numeric" },
		]);
		assert.equal(date.labelBottom, 22);
		assert.equal(date.secLabelBottom, 40);
		assert.equal(num.labelBottom, 26);
		assert.equal(num.secLabelBottom, 0);
	});
});

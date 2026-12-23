import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
	DEFAULT_GUTTER_TOTAL,
	computeAxisOffsets,
	gutterTotal,
	measureYAxisGutter,
	sumGutterTotals,
} from "../axisGutters.js";

const layout = {
	A: { total: 50 },
	B: { total: 30 },
	C: { total: 64 },
};

describe("gutterTotal", () => {
	it("returns the configured total", () => {
		assert.equal(gutterTotal(layout, "A"), 50);
	});

	it("falls back to the default when the axis is missing", () => {
		assert.equal(gutterTotal(layout, "missing"), DEFAULT_GUTTER_TOTAL);
	});

	it("falls back to the default when total is zero/falsy", () => {
		assert.equal(gutterTotal({ Z: { total: 0 } }, "Z"), DEFAULT_GUTTER_TOTAL);
	});
});

describe("computeAxisOffsets", () => {
	it("returns an empty map for no axes", () => {
		assert.deepEqual(computeAxisOffsets([], layout), {});
	});

	it("places the first axis flush (offset 0) and stacks the rest outward", () => {
		assert.deepEqual(
			computeAxisOffsets([{ id: "A" }, { id: "B" }, { id: "C" }], layout),
			{ A: 0, B: 50, C: 80 },
		);
	});

	it("uses the default width for axes missing from the layout", () => {
		assert.deepEqual(
			computeAxisOffsets([{ id: "A" }, { id: "missing" }], layout),
			{
				A: 0,
				missing: 50,
			},
		);
	});
});

describe("sumGutterTotals", () => {
	it("returns 0 for no axes", () => {
		assert.equal(sumGutterTotals([], layout), 0);
	});

	it("sums the configured gutter widths", () => {
		assert.equal(sumGutterTotals([{ id: "A" }, { id: "B" }], layout), 80);
	});

	it("includes the default for missing axes", () => {
		assert.equal(
			sumGutterTotals([{ id: "A" }, { id: "missing" }], layout),
			50 + DEFAULT_GUTTER_TOTAL,
		);
	});
});

describe("measureYAxisGutter", () => {
	it("sizes a categorical gutter from the widest category label", () => {
		// widest is "Charlie" (7 chars) -> labelWidth = 7*6 = 42, total = 66
		const r = measureYAxisGutter({ min: 0, max: 2 }, 500, [
			"A",
			"Bee",
			"Charlie",
		]);
		assert.deepEqual(r, { label: 42, total: 66 });
	});

	it("treats empty/undefined category labels as 1 char wide", () => {
		const r = measureYAxisGutter({ min: 0, max: 0 }, 500, []);
		assert.deepEqual(r, { label: 6, total: 30 });
	});

	it("caps the categorical label width at 100px", () => {
		const r = measureYAxisGutter({ min: 0, max: 1 }, 500, ["a".repeat(50)]);
		assert.deepEqual(r, { label: 100, total: 124 });
	});

	it("sizes a numeric gutter from the formatted range endpoints", () => {
		const r = measureYAxisGutter({ min: 0, max: 100 }, 500, undefined);
		// integer ticks at this scale -> 3-char endpoint "100"
		assert.equal(r.label % 6, 0);
		assert.equal(r.total, r.label + 24);
		assert.ok(r.label >= 6);
		assert.ok(r.label <= 100);
	});

	it("grows the numeric gutter when negative endpoints need more chars", () => {
		const narrow = measureYAxisGutter({ min: 0, max: 100 }, 500, undefined);
		const wide = measureYAxisGutter({ min: -1000, max: 100 }, 500, undefined);
		assert.ok(wide.label > narrow.label);
		assert.equal(wide.total, wide.label + 24);
	});
});

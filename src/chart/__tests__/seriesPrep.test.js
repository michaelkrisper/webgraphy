import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

import {
	computeDataSlice,
	computeDrawRanges,
	getOrComputeMonotonicity,
	getOrComputeSegments,
} from "../seriesPrep.js";

describe("getOrComputeMonotonicity", () => {
	it("returns true for a monotonically non-decreasing array", () => {
		const arr = new Float32Array([1, 2, 3, 3, 5]);
		assert.equal(getOrComputeMonotonicity(arr, new WeakMap()), true);
	});

	it("returns false when a value drops below its predecessor", () => {
		const arr = new Float32Array([1, 2, 1, 3]);
		assert.equal(getOrComputeMonotonicity(arr, new WeakMap()), false);
	});

	it("returns false when the array contains NaN", () => {
		const arr = new Float32Array([1, 2, NaN, 3]);
		assert.equal(getOrComputeMonotonicity(arr, new WeakMap()), false);
	});

	it("treats single-element and empty arrays as monotonic", () => {
		assert.equal(
			getOrComputeMonotonicity(new Float32Array([42]), new WeakMap()),
			true,
		);
		assert.equal(
			getOrComputeMonotonicity(new Float32Array(), new WeakMap()),
			true,
		);
	});

	it("memoizes the result by Float32Array identity", () => {
		const arr = new Float32Array([1, 2, 3]);
		const cache = new WeakMap();
		getOrComputeMonotonicity(arr, cache);
		const spy = mock.method(cache, "set");
		// Same array -> cache hit, no set
		getOrComputeMonotonicity(arr, cache);
		assert.equal(spy.mock.callCount(), 0);
	});
});

describe("getOrComputeSegments", () => {
	it("yields one segment covering the whole array when y has no NaNs", () => {
		const xData = new Float32Array([0, 1, 2, 3]);
		const yData = new Float32Array([10, 20, 30, 40]);
		assert.deepEqual(getOrComputeSegments(xData, yData, new WeakMap()), [
			{ start: 0, end: 3 },
		]);
	});

	it("splits on NaN gaps in y", () => {
		const xData = new Float32Array([0, 1, 2, 3, 4]);
		const yData = new Float32Array([1, NaN, 3, NaN, 5]);
		assert.deepEqual(getOrComputeSegments(xData, yData, new WeakMap()), [
			{ start: 0, end: 0 },
			{ start: 2, end: 2 },
			{ start: 4, end: 4 },
		]);
	});

	it("splits on a backward x jump (wrap)", () => {
		const xData = new Float32Array([0, 1, 2, 0, 1]);
		const yData = new Float32Array([1, 2, 3, 4, 5]);
		assert.deepEqual(getOrComputeSegments(xData, yData, new WeakMap()), [
			{ start: 0, end: 2 },
			{ start: 3, end: 4 },
		]);
	});

	it("closes the trailing segment at the array end", () => {
		const xData = new Float32Array([0, 1, 2]);
		const yData = new Float32Array([NaN, 2, 3]);
		assert.deepEqual(getOrComputeSegments(xData, yData, new WeakMap()), [
			{ start: 1, end: 2 },
		]);
	});

	it("memoizes per (yData, xData) identity pair", () => {
		const xData = new Float32Array([0, 1, 2]);
		const yData = new Float32Array([1, 2, 3]);
		const cache = new WeakMap();
		const first = getOrComputeSegments(xData, yData, cache);
		const second = getOrComputeSegments(xData, yData, cache);
		assert.equal(second, first);
	});

	it("recomputes breaks when the same y column is paired with a new x column", () => {
		// Switching a dataset's x column keeps the y array; the backward jump in
		// the new x column must still split the series.
		const yData = new Float32Array([1, 2, 3, 4]);
		const xSorted = new Float32Array([0, 1, 2, 3]);
		const xWrapped = new Float32Array([0, 1, 0, 1]);
		const cache = new WeakMap();
		assert.deepEqual(getOrComputeSegments(xSorted, yData, cache), [
			{ start: 0, end: 3 },
		]);
		assert.deepEqual(getOrComputeSegments(xWrapped, yData, cache), [
			{ start: 0, end: 1 },
			{ start: 2, end: 3 },
		]);
		// Both pairings stay cached independently.
		assert.deepEqual(getOrComputeSegments(xSorted, yData, cache), [
			{ start: 0, end: 3 },
		]);
	});
});

describe("computeDataSlice", () => {
	it("returns the full array for non-monotonic data", () => {
		const xData = new Float32Array([0, 5, 2, 10]);
		const r = computeDataSlice(xData, 0, 10, 0, false);
		assert.deepEqual(r, { sliceStart: 0, sliceEnd: 3 });
	});

	it("returns a slice covering the visible window plus one sample on each side", () => {
		const xData = new Float32Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
		const r = computeDataSlice(xData, 3.5, 6.5, 0, true);
		// findLastLE(3.5) -> idx 3 (value 3), -1 padding -> 2
		// findFirstGE(6.5) -> idx 7 (value 7), +1 padding -> 8
		assert.deepEqual(r, { sliceStart: 2, sliceEnd: 8 });
	});

	it("clamps the slice to array bounds", () => {
		const xData = new Float32Array([10, 20, 30]);
		// window covers everything
		assert.deepEqual(computeDataSlice(xData, 0, 100, 0, true), {
			sliceStart: 0,
			sliceEnd: 2,
		});
	});

	it("respects xRef offsets when matching the window", () => {
		// stored values are deltas; absolute = stored + ref
		const xData = new Float32Array([0, 1, 2, 3]);
		const ref = 1000;
		const windowStart = ref + 1;
		const windowEnd = ref + 2;
		// window in absolute coords
		const r = computeDataSlice(xData, windowStart, windowEnd, ref, true);
		// absolute values are [1000, 1001, 1002, 1003]
		// findLastLE(windowStart) -> idx 1, -1 padding -> 0
		// findFirstGE(windowEnd) -> idx 2, +1 padding -> 3
		assert.deepEqual(r, { sliceStart: 0, sliceEnd: 3 });
	});
});

describe("computeDrawRanges", () => {
	it("emits every segment unchanged for non-monotonic data", () => {
		const segments = [
			{ start: 0, end: 3 },
			{ start: 7, end: 9 },
		];
		const out = [];
		computeDrawRanges(segments, false, 0, 0, out);
		assert.deepEqual(out, [
			{ start: 0, count: 4 },
			{ start: 7, count: 3 },
		]);
	});

	it("clips segments to the visible slice for monotonic data", () => {
		const segments = [{ start: 0, end: 10 }];
		const out = [];
		computeDrawRanges(segments, true, 3, 7, out);
		assert.deepEqual(out, [{ start: 3, count: 5 }]);
	});

	it("skips segments entirely before the slice", () => {
		const segments = [
			{ start: 0, end: 2 },
			{ start: 5, end: 10 },
		];
		const out = [];
		computeDrawRanges(segments, true, 5, 10, out);
		assert.deepEqual(out, [{ start: 5, count: 6 }]);
	});

	it("stops scanning after a segment starts past the slice end", () => {
		const segments = [
			{ start: 0, end: 5 },
			{ start: 6, end: 10 },
			{ start: 20, end: 30 },
		];
		const out = [];
		computeDrawRanges(segments, true, 0, 15, out);
		assert.deepEqual(out, [
			{ start: 0, count: 6 },
			{ start: 6, count: 5 },
		]);
	});

	it("reuses existing scratch slots and truncates trailing entries", () => {
		const out = [
			{ start: 999, count: 999 },
			{ start: 999, count: 999 },
			{ start: 999, count: 999 },
		];
		computeDrawRanges([{ start: 0, end: 5 }], true, 0, 10, out);
		// One range written; scratch truncated to length 1.
		assert.deepEqual(out, [{ start: 0, count: 6 }]);
	});

	it("returns an empty result when no segments overlap the slice", () => {
		const out = [{ start: 1, count: 1 }];
		computeDrawRanges([{ start: 100, end: 200 }], true, 0, 10, out);
		assert.deepEqual(out, []);
	});
});

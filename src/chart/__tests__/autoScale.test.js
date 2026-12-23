import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { visibleYBounds } from "../autoScale.js";

const f32 = (v) => Float32Array.from(v);

describe("visibleYBounds", () => {
	it("slices sorted x by binary search", () => {
		const x = f32([0, 1, 2, 3, 4, 5]);
		const y = f32([100, 1, 2, 3, 4, -100]);
		assert.deepEqual(visibleYBounds(x, 0, y, 0, 1, 4), { min: 1, max: 4 });
	});

	it("scans unsorted (scatter) x linearly instead of binary-searching", () => {
		// Binary search over this x lands on the wrong slice and misses the
		// visible extremes at indices 0 and 5.
		const x = f32([2, 9, 0, 8, 1, 3]);
		const y = f32([-50, 1000, 7, -1000, 5, 60]);
		assert.deepEqual(visibleYBounds(x, 0, y, 0, 0, 3), { min: -50, max: 60 });
	});

	it("treats NaN x as unsorted and skips those points", () => {
		const x = f32([0, 1, NaN, 3]);
		const y = f32([1, 2, 999, 4]);
		assert.deepEqual(visibleYBounds(x, 0, y, 0, 0, 3), { min: 1, max: 4 });
	});

	it("applies refPoint offsets on both axes", () => {
		const x = f32([5, 1, 3]);
		const y = f32([1, 2, 3]);
		assert.deepEqual(visibleYBounds(x, 1000, y, 10, 1000, 1003), {
			min: 12,
			max: 13,
		});
	});

	it("returns null when nothing is visible", () => {
		assert.equal(
			visibleYBounds(f32([0, 1, 2]), 0, f32([1, 2, 3]), 0, 5, 6),
			null,
		);
		assert.equal(
			visibleYBounds(f32([2, 0, 1]), 0, f32([1, 2, 3]), 0, 5, 6),
			null,
		);
	});
});

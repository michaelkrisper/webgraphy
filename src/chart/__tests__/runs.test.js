import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { findRuns, isSorted, visibleRuns } from "../runs.js";

const f = (...values) => new Float32Array(values);

describe("isSorted", () => {
	it("wants values that never fall, and all of them", () => {
		assert.ok(isSorted(f()));
		assert.ok(isSorted(f(1)));
		assert.ok(isSorted(f(1, 1, 2)));
		assert.ok(!isSorted(f(1, 3, 2)));
		assert.ok(!isSorted(f(1, NaN, 2)));
		assert.ok(!isSorted(f(NaN, 1)));
	});
});

describe("findRuns", () => {
	it("splits at missing values and where x jumps back", () => {
		assert.deepEqual(findRuns(f(0, 1, 2), f(5, 5, 5)), [0, 3]);
		assert.deepEqual(
			findRuns(f(0, 1, 2, 3, 4, 5), f(NaN, 5, 5, NaN, 5, NaN)),
			[1, 2, 4, 1],
		);
		assert.deepEqual(findRuns(f(0, 1, 0, 1), f(5, 5, 5, 5)), [0, 2, 2, 2]);
		assert.deepEqual(findRuns(f(0, 1), f(NaN, NaN)), []);
		assert.deepEqual(findRuns(f(), f()), []);
	});
});

describe("visibleRuns", () => {
	const x = Float32Array.from({ length: 100 }, (_, i) => i);

	it("cuts to the window and one sample beyond", () => {
		assert.deepEqual(visibleRuns([0, 100], x, 0, 10, 20), [9, 13]);
		assert.deepEqual(visibleRuns([0, 100], x, 1000, 1010, 1020), [9, 13]);
		assert.deepEqual(visibleRuns([0, 100], x, 0, -5, 200), [0, 100]);
		assert.deepEqual(visibleRuns([0, 100], x, 0, 10.5, 10.6), [10, 2]);
	});

	it("leaves out runs beyond it", () => {
		const runs = [0, 5, 6, 10, 20, 30, 60, 40];
		assert.deepEqual(visibleRuns(runs, x, 0, 10, 25), [9, 7, 20, 7]);
		assert.deepEqual(visibleRuns(runs, x, 0, 52, 58), []);
	});

	it("keeps all without a sorted x", () => {
		assert.deepEqual(visibleRuns([0, 3], f(5, 1, 9), 0, 100, 200), [0, 3]);
	});
});

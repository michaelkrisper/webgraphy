import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { findClosest, findFirstGE, findLastLE } from "../binarySearch.js";

describe("binary searches", () => {
	const column = [1, 3, 3, 3, 8, 10];

	it("agree with looking at every value", () => {
		for (const ref of [0, 100])
			for (let target = 0; target <= 11.5; target += 0.5) {
				const absolute = column.map((v) => v + ref);
				const at = target + ref;
				const first = absolute.findIndex((v) => v >= at);
				assert.equal(
					findFirstGE(column, at, ref),
					first === -1 ? column.length : first,
				);
				assert.equal(
					findLastLE(column, at, ref),
					absolute.findLastIndex((v) => v <= at),
				);
				const gaps = absolute.map((v) => Math.abs(v - at));
				assert.equal(gaps[findClosest(column, at, ref)], Math.min(...gaps));
			}
	});

	it("cope with an empty column", () => {
		assert.equal(findFirstGE([], 5), 0);
		assert.equal(findLastLE([], 5), -1);
		assert.equal(findClosest([], 5), 0);
	});

	it("take the later of two values equally close", () => {
		assert.equal(findClosest([0, 10], 5), 1);
	});
});

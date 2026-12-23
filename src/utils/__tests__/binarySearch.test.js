import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
	findClosest,
	findExact,
	findFirstGE,
	findLastLE,
	findSegmentStartIndex,
} from "../binarySearch.js";

describe("findLastLE", () => {
	it("returns last index whose value <= target", () => {
		const arr = [0, 1, 2, 5, 8];
		assert.equal(findLastLE(arr, 5), 3);
		assert.equal(findLastLE(arr, 6), 3);
		assert.equal(findLastLE(arr, 0), 0);
	});

	it("respects refOffset", () => {
		const arr = new Float32Array([0, 1, 2, 5, 8]);
		// values shifted by 10 -> [10,11,12,15,18]; target 12 -> idx 2
		assert.equal(findLastLE(arr, 12, 10), 2);
	});

	it("returns fallback when no element matches", () => {
		assert.equal(findLastLE([5, 6, 7], 3, 0, -1), -1);
	});
});

describe("findFirstGE", () => {
	it("returns first index whose value >= target", () => {
		const arr = [0, 1, 2, 5, 8];
		assert.equal(findFirstGE(arr, 3), 3);
		assert.equal(findFirstGE(arr, 0), 0);
		assert.equal(findFirstGE(arr, 8), 4);
	});

	it("respects refOffset", () => {
		const arr = new Float32Array([0, 1, 2, 5, 8]);
		// shifted +10 -> first >= 13 is idx 3 (value 15)
		assert.equal(findFirstGE(arr, 13, 10), 3);
	});

	it("returns fallback when no element matches", () => {
		assert.equal(findFirstGE([1, 2, 3], 10, 0, -1), -1);
	});
});

describe("findClosest", () => {
	it("returns nearest index", () => {
		const arr = [0, 10, 20, 30];
		assert.equal(findClosest(arr, 12), 1);
		assert.equal(findClosest(arr, 16), 2);
		assert.equal(findClosest(arr, -5), 0);
		assert.equal(findClosest(arr, 100), 3);
	});

	it("respects refOffset", () => {
		const arr = new Float32Array([0, 10, 20]);
		// shifted +5 -> [5,15,25]; closest to 14 is idx 1
		assert.equal(findClosest(arr, 14, 5), 1);
	});

	it("returns 0 on empty input", () => {
		assert.equal(findClosest([], 5), 0);
	});
});

describe("findSegmentStartIndex", () => {
	it("returns correct segment index when sliceStart is strictly inside a segment", () => {
		const segments = [
			{ start: 0, end: 10 },
			{ start: 15, end: 25 },
			{ start: 30, end: 40 },
		];
		assert.equal(findSegmentStartIndex(segments, 20), 1);
	});

	it("returns correct segment index when sliceStart matches a segment's start boundary", () => {
		const segments = [
			{ start: 0, end: 10 },
			{ start: 15, end: 25 },
			{ start: 30, end: 40 },
		];
		assert.equal(findSegmentStartIndex(segments, 15), 1);
	});

	it("returns correct segment index when sliceStart is before the first segment", () => {
		const segments = [
			{ start: 10, end: 20 },
			{ start: 30, end: 40 },
		];
		assert.equal(findSegmentStartIndex(segments, 5), 0);
	});

	it("returns 0 when sliceStart is after all segments", () => {
		const segments = [
			{ start: 0, end: 10 },
			{ start: 15, end: 25 },
		];
		assert.equal(findSegmentStartIndex(segments, 50), 0);
	});

	it("works correctly with a single-segment array", () => {
		const segments = [{ start: 10, end: 20 }];
		assert.equal(findSegmentStartIndex(segments, 15), 0);
		assert.equal(findSegmentStartIndex(segments, 5), 0);
		assert.equal(findSegmentStartIndex(segments, 25), 0);
	});
});

describe("findExact", () => {
	it("returns index of target", () => {
		const arr = [0, 1.5, 3, 4.5, 6];
		assert.equal(findExact(arr, 3), 2);
		assert.equal(findExact(arr, 6), 4);
		assert.equal(findExact(arr, 0), 0);
	});

	it("returns -1 if target is not found", () => {
		const arr = [0, 1.5, 3, 4.5, 6];
		assert.equal(findExact(arr, 5), -1);
		assert.equal(findExact(arr, -1), -1);
		assert.equal(findExact(arr, 7), -1);
	});

	it("returns -1 on empty array", () => {
		assert.equal(findExact([], 5), -1);
	});
});

// The parts of a series that hang together.

import { findFirstGE, findLastLE } from "../utils/binarySearch.js";

/** @import { Runs } from "../utils/decimation.js" */

// Columns never change, so whether one is sorted is found out once.
/** @type {WeakMap<Float32Array, boolean>} */
const sorted = new WeakMap();

/**
 * Whether the values never fall and none is missing.
 * @param {Float32Array} x
 */
export function isSorted(x) {
	let is = sorted.get(x);
	if (is === undefined) {
		let i = 1;
		while (i < x.length && x[i] >= x[i - 1]) i++;
		is = i >= x.length && !Number.isNaN(x[0]);
		sorted.set(x, is);
	}
	return is;
}

/**
 * Splits a series wherever y is missing or x jumps back.
 * @param {Float32Array} x
 * @param {Float32Array} y
 */
export function findRuns(x, y) {
	/** @type {Runs} */
	const runs = [];
	let start = -1;
	for (let i = 0; i <= y.length; i++) {
		const missing = i === y.length || Number.isNaN(y[i]);
		if (start !== -1 && (missing || x[i] < x[i - 1])) {
			runs.push(start, i - start);
			start = -1;
		}
		if (start === -1 && !missing) start = i;
	}
	return runs;
}

/**
 * What of the runs lies between `min` and `max`, and one sample beyond on
 * either side. Without a sorted x that cannot be told, so it is everything.
 * @param {Runs} runs
 * @param {Float32Array} x
 * @param {number} ref added to x
 * @param {number} min
 * @param {number} max
 */
export function visibleRuns(runs, x, ref, min, max) {
	if (!isSorted(x)) return runs;
	const from = findFirstGE(x, min, ref) - 1;
	const to = findLastLE(x, max, ref) + 1;
	// The first run that ends behind `from`.
	let lo = 0;
	let hi = runs.length / 2;
	while (lo < hi) {
		const mid = (lo + hi) >>> 1;
		if (runs[2 * mid] + runs[2 * mid + 1] > from) hi = mid;
		else lo = mid + 1;
	}
	/** @type {Runs} */
	const visible = [];
	for (let r = 2 * lo; r < runs.length && runs[r] <= to; r += 2) {
		const start = Math.max(runs[r], from);
		const end = Math.min(runs[r] + runs[r + 1], to + 1);
		visible.push(start, end - start);
	}
	return visible;
}

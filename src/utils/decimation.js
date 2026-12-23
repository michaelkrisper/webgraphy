/**
 * M4 decimation: of all samples that share a bucket along x, only the first,
 * the lowest, the highest and the last are kept, which draws the same line.
 *
 * Buckets lie on a grid anchored at 0, on a log axis at 10⁰ and uniform in
 * decades. They therefore do not move with the visible window, and with widths
 * that are powers of two each one is exactly two of the next finer grid: a
 * coarse result can be made from a finer one.
 */

import { findFirstGE } from "./binarySearch.js";

/** Consecutive samples as flat pairs of start and count. @typedef {number[]} Runs */

/**
 * Index k of the log bucket with 10^(k·w) <= x < 10^((k+1)·w). Decided by the
 * edges themselves, as log10 may round across one.
 * @param {number} x
 * @param {number} w
 */
export function logBucketIndex(x, w) {
	const k = Math.floor(Math.log10(x) / w);
	if (10 ** (k * w) > x) return k - 1;
	return 10 ** ((k + 1) * w) <= x ? k + 1 : k;
}

/**
 * The first sample behind `i` that is at `target` or beyond, found quickly if
 * it is near.
 * @param {Float32Array} x
 * @param {number} target
 * @param {number} ref
 * @param {number} i
 * @param {number} end
 */
function gallop(x, target, ref, i, end) {
	let step = 1;
	while (i + step < end && x[i + step] + ref < target) {
		i += step;
		step *= 2;
	}
	let lo = i + 1;
	let hi = Math.min(i + step, end);
	while (lo < hi) {
		const mid = (lo + hi) >>> 1;
		if (x[mid] + ref < target) lo = mid + 1;
		else hi = mid;
	}
	return lo;
}

// Reused between calls; every result is a copy.
let outX = new Float32Array(1 << 14);
let outY = new Float32Array(1 << 14);

/** @param {Float32Array} full */
function twice(full) {
	const bigger = new Float32Array(full.length * 2);
	bigger.set(full);
	return bigger;
}

/**
 * The samples to draw between `min` and `max`, and one beyond on either side.
 * Every run of the input becomes one of the result, so gaps stay open; samples
 * without a y value are skipped.
 * @param {Float32Array} x rising
 * @param {Float32Array} y
 * @param {Runs} runs
 * @param {number} ref added to x
 * @param {number} min
 * @param {number} max
 * @param {number} width of a bucket, in decades on a log axis
 * @param {boolean} log
 * @returns {{ x: Float32Array, y: Float32Array, runs: Runs }}
 */
export function decimate(x, y, runs, ref, min, max, width, log) {
	/** @type {Runs} */
	const outRuns = [];
	let n = 0;
	/** @param {number} i */
	const keep = (i) => {
		if (n === outX.length) {
			outX = twice(outX);
			outY = twice(outY);
		}
		outX[n] = x[i];
		outY[n++] = y[i];
	};
	/** @param {number} k */
	const edge = (k) => (log ? 10 ** (k * width) : k * width);
	/** @param {number} value */
	const bucketOf = (value) =>
		log ? logBucketIndex(value, width) : Math.floor(value / width);

	// On a log axis nothing up to 0 has a place.
	const first = log ? findFirstGE(x, Number.MIN_VALUE, ref) : 0;
	for (let r = 0; r < runs.length; r += 2) {
		const start = Math.max(runs[r], first);
		const end = runs[r] + runs[r + 1];
		if (start >= end || x[end - 1] + ref < min) continue;
		if (x[start] + ref > max) break;
		const from = n;

		let i = start;
		if (x[start] + ref < min) {
			i = Math.max(start, findFirstGE(x, edge(bucketOf(min)), ref));
			let before = i - 1;
			while (before >= start && Number.isNaN(y[before])) before--;
			if (before >= start) keep(before);
		}
		while (i < end) {
			const bucket = bucketOf(x[i] + ref);
			if (edge(bucket) >= max) break;
			const next = gallop(x, edge(bucket + 1), ref, i, end);
			let head = -1;
			let low = -1;
			let high = -1;
			let last = -1;
			for (let j = i; j < next; j++) {
				const v = y[j];
				if (Number.isNaN(v)) continue;
				if (head === -1) head = low = high = j;
				else if (v < y[low]) low = j;
				else if (v > y[high]) high = j;
				last = j;
			}
			i = next;
			if (head === -1) continue;
			const a = Math.min(low, high);
			const b = Math.max(low, high);
			keep(head);
			if (a !== head && a !== last) keep(a);
			if (b !== head && b !== last && b !== a) keep(b);
			if (last !== head) keep(last);
		}
		while (i < end && Number.isNaN(y[i])) i++;
		if (i < end) keep(i);
		if (n > from) outRuns.push(from, n - from);
	}
	return { x: outX.slice(0, n), y: outY.slice(0, n), runs: outRuns };
}

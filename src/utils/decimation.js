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

/**
 * @param {Float32Array} xData
 * @param {Float32Array} yData
 * @param {number} threshold
 * @param {{ x: Float32Array; y: Float32Array }} [out]
 * @returns {{ x: Float32Array; y: Float32Array }}
 */
export function m4Float32(
	xData,
	yData,
	threshold, // output size; actual buckets = threshold / 4
	out,
) {
	const n = xData.length;
	if (n <= threshold) {
		if (out) {
			if (out.x.length < n) {
				out.x = new Float32Array(n);
				out.y = new Float32Array(n);
			}
			out.x.set(xData);
			out.y.set(yData);
			return { x: out.x.subarray(0, n), y: out.y.subarray(0, n) };
		}
		return { x: xData, y: yData };
	}

	const numBuckets = Math.max(1, Math.floor(threshold / 4));
	const bucketSize = n / numBuckets;

	const maxPoints = numBuckets * 5;
	let xOut = out ? out.x : new Float32Array(maxPoints);
	let yOut = out ? out.y : new Float32Array(maxPoints);
	if (xOut.length < maxPoints) {
		xOut = new Float32Array(maxPoints);
		yOut = new Float32Array(maxPoints);
	}

	let outIdx = 0;
	// Use a simple array instead of TypedArray for fast local access
	const bucket = [0, 0, 0, 0, 0];

	for (let b = 0; b < numBuckets; b++) {
		const start = Math.floor(b * bucketSize);
		const end = Math.min(n - 1, Math.floor((b + 1) * bucketSize) - 1);
		if (start > end) continue;

		let minIdx = -1,
			maxIdx = -1,
			nanIdx = -1;
		for (let i = start; i <= end; i++) {
			if (Number.isNaN(yData[i]) || Number.isNaN(xData[i])) {
				if (nanIdx === -1) nanIdx = i;
			} else {
				if (minIdx === -1 || yData[i] < yData[minIdx]) minIdx = i;
				if (maxIdx === -1 || yData[i] > yData[maxIdx]) maxIdx = i;
			}
		}

		let len = 0;
		bucket[len++] = start;
		if (minIdx !== -1 && minIdx !== start && minIdx !== end)
			bucket[len++] = minIdx;
		if (maxIdx !== -1 && maxIdx !== start && maxIdx !== end && maxIdx !== minIdx)
			bucket[len++] = maxIdx;
		if (
			nanIdx !== -1 &&
			nanIdx !== start &&
			nanIdx !== end &&
			nanIdx !== minIdx &&
			nanIdx !== maxIdx
		)
			bucket[len++] = nanIdx;
		if (end !== start) bucket[len++] = end;

		if (len === 5) {
			if (bucket[1] > bucket[2]) {
				const t = bucket[1];
				bucket[1] = bucket[2];
				bucket[2] = t;
			}
			if (bucket[2] > bucket[3]) {
				const t = bucket[2];
				bucket[2] = bucket[3];
				bucket[3] = t;
			}
			if (bucket[1] > bucket[2]) {
				const t = bucket[1];
				bucket[1] = bucket[2];
				bucket[2] = t;
			}
		} else if (len === 4) {
			if (bucket[1] > bucket[2]) {
				const t = bucket[1];
				bucket[1] = bucket[2];
				bucket[2] = t;
			}
		} else if (len === 3) {
			if (bucket[1] > bucket[2]) {
				const t = bucket[1];
				bucket[1] = bucket[2];
				bucket[2] = t;
			}
		}

		for (let i = 0; i < len; i++) {
			const idx = bucket[i];
			xOut[outIdx] = xData[idx];
			yOut[outIdx] = yData[idx];
			outIdx++;
		}
	}

	if (out) {
		out.x = xOut;
		out.y = yOut;
	}
	return { x: xOut.subarray(0, outIdx), y: yOut.subarray(0, outIdx) };
}

/**
 * M4 downsampling for Float32Array columns.
 * Per bucket: emit (first, last, min, max) — preserves visible extrema for line plots.
 */

import {
	findFirstGE,
	findLastLE,
	findSegmentStartIndex,
} from "./binarySearch.js";

/**
 * Pixel-anchored M4 decimation. Buckets are X-world intervals tied to screen pixels,
 * so bucket boundaries do not shift with slice length — eliminates sample jumping under zoom.
 *
 * Requires xData strictly monotonically increasing.
 *
 * Bucket grid is anchored at world X = 0 with step `bucketWidth`, so boundaries are
 * absolute (k * bucketWidth). Pan within fixed zoom keeps every point on the same bucket,
 * so cached output does not flip extrema as the window shifts.
 *
 * Iterates buckets covering [xMin, xMax). xMin is snapped down to the nearest grid line.
 * Per bucket: emit (first, min, max, last) sorted by index. Empty buckets skipped.
 * @param {Float32Array} xData
 * @param {Float32Array} yData
 * @param {number} xRef
 * @param {number} xMin
 * @param {number} xMax
 * @param {number} bucketWidth
 * @param {{ x: Float32Array; y: Float32Array }} [out]
 * @returns {{ x: Float32Array; y: Float32Array }}
 */
export function m4ByXFloat32(xData, yData, xRef, xMin, xMax, bucketWidth, out) {
	const n = xData.length;
	const numBuckets =
		bucketWidth > 0 ? Math.ceil((xMax - xMin) / bucketWidth) + 1 : 0;
	const maxPoints = Math.max(4, numBuckets * 4);
	let xOut = out ? out.x : new Float32Array(maxPoints);
	let yOut = out ? out.y : new Float32Array(maxPoints);
	if (xOut.length < maxPoints) {
		xOut = new Float32Array(maxPoints);
		yOut = new Float32Array(maxPoints);
	}

	if (n === 0 || numBuckets <= 0 || xMax <= xMin || bucketWidth <= 0) {
		if (out) {
			out.x = xOut;
			out.y = yOut;
		}
		return { x: xOut.subarray(0, 0), y: yOut.subarray(0, 0) };
	}

	// Snap xMin DOWN to global grid (anchored at world X = 0). Without this,
	// pan offsets within a quantization step would re-slice the bucket grid
	// and cause cached extrema to flip — the "jumping points" effect.
	const gridStart = Math.floor(xMin / bucketWidth) * bucketWidth;
	let outIdx = 0;
	const bucket = [0, 0, 0, 0];

	let i = findFirstGE(xData, gridStart - xRef, 0, n);

	// Continuity anchor: emit last point before xMin (if any, non-NaN) so the line
	// enters from the left edge instead of starting inside the viewport.
	if (i > 0) {
		let anchor = i - 1;
		while (anchor >= 0 && Number.isNaN(yData[anchor])) anchor--;
		if (anchor >= 0) {
			xOut[outIdx] = xData[anchor];
			yOut[outIdx] = yData[anchor];
			outIdx++;
		}
	}

	for (let b = 0; b < numBuckets; b++) {
		if (i >= n) break;
		const bEnd = gridStart + (b + 1) * bucketWidth;
		if (bEnd - bucketWidth >= xMax) break;
		const firstIdx = i;
		let lastIdx = -1;
		let minIdx = -1;
		let maxIdx = -1;

		while (i < n && xData[i] + xRef < bEnd) {
			const y = yData[i];
			if (!Number.isNaN(y)) {
				if (minIdx === -1 || y < yData[minIdx]) minIdx = i;
				if (maxIdx === -1 || y > yData[maxIdx]) maxIdx = i;
				lastIdx = i;
			}
			i++;
		}

		if (minIdx === -1) continue;

		const start =
			firstIdx < n && !Number.isNaN(yData[firstIdx]) ? firstIdx : minIdx;
		const end = lastIdx;

		let len = 0;
		bucket[len++] = start;
		if (minIdx !== start && minIdx !== end) bucket[len++] = minIdx;
		if (maxIdx !== start && maxIdx !== end && maxIdx !== minIdx)
			bucket[len++] = maxIdx;
		if (end !== start) bucket[len++] = end;

		if (len === 4) {
			if (bucket[1] > bucket[2]) {
				const tmp = bucket[1];
				bucket[1] = bucket[2];
				bucket[2] = tmp;
			}
		} else if (len === 3) {
			if (bucket[1] > bucket[2]) {
				const tmp = bucket[1];
				bucket[1] = bucket[2];
				bucket[2] = tmp;
			}
		}

		for (let k = 0; k < len; k++) {
			const idx = bucket[k];
			if (outIdx >= xOut.length) {
				const grown = new Float32Array(xOut.length * 2);
				const grownY = new Float32Array(yOut.length * 2);
				grown.set(xOut);
				grownY.set(yOut);
				xOut = grown;
				yOut = grownY;
			}
			xOut[outIdx] = xData[idx];
			yOut[outIdx] = yData[idx];
			outIdx++;
		}
	}

	// Trailing continuity anchor: first non-NaN point at/after xMax so the line
	// exits through the right edge.
	if (i < n) {
		let anchor = i;
		while (anchor < n && Number.isNaN(yData[anchor])) anchor++;
		if (anchor < n) {
			if (outIdx >= xOut.length) {
				const grown = new Float32Array(xOut.length * 2 || 4);
				const grownY = new Float32Array(yOut.length * 2 || 4);
				grown.set(xOut);
				grownY.set(yOut);
				xOut = grown;
				yOut = grownY;
			}
			xOut[outIdx] = xData[anchor];
			yOut[outIdx] = yData[anchor];
			outIdx++;
		}
	}

	if (out) {
		out.x = xOut;
		out.y = yOut;
	}
	return { x: xOut.subarray(0, outIdx), y: yOut.subarray(0, outIdx) };
}

/**
 * Index k of the log-uniform bucket holding `x` (> 0), i.e. the k with
 * 10^(k·w) <= x < 10^((k+1)·w). Membership is decided against bucket edges
 * computed exactly as `10 ** (k * w)` — the same expression every log-bucket
 * walk compares against — so the scan and the octave merge agree on samples
 * where log10 would round across an edge. With w a power of two, k·w is exact
 * and the edges of an octave nest bit-for-bit in the next coarser one.
 * @param {number} x
 * @param {number} w
 * @returns {number}
 */
export function logBucketIndex(x, w) {
	let k = Math.floor(Math.log10(x) / w);
	if (10 ** (k * w) > x) k--;
	else if (10 ** ((k + 1) * w) <= x) k++;
	return k;
}

/**
 * First index in [from, n) with `xData[j] + xRef >= target`, else n. Galloping
 * (doubling probe, then binary search) costs O(log distance), so it is cheap
 * both for sparse buckets (answer is next door) and dense ones.
 * @param {Float32Array} xData
 * @param {number} xRef
 * @param {number} target
 * @param {number} from
 * @param {number} n
 * @returns {number}
 */
function gallopFirstGE(xData, xRef, target, from, n) {
	if (from >= n || xData[from] + xRef >= target) return from;
	let prev = from;
	let step = 1;
	let probe = from + 1;
	while (probe < n && xData[probe] + xRef < target) {
		prev = probe;
		step *= 2;
		probe = prev + step;
	}
	let lo = prev + 1;
	let hi = Math.min(probe, n);
	while (lo < hi) {
		const mid = (lo + hi) >>> 1;
		if (xData[mid] + xRef < target) lo = mid + 1;
		else hi = mid;
	}
	return lo;
}

/**
 * `m4ByXFloat32` for a log x axis: buckets are uniform in log10(x) — i.e.
 * pixel-sized on screen — with `bucketWidth` in decades and the grid anchored
 * at x = 1 (log10 = 0), so it nests across octaves exactly like the linear
 * grid. `xMin`/`xMax` are absolute data units and must be > 0; samples with
 * x <= 0 have no position on a log axis and are never emitted (the line
 * shader drops a segment touching one like a gap, so nothing is lost).
 *
 * Bucket edges are found by galloping binary search on the sorted column
 * (absolute x = xRef + v), so the per-sample loop only touches y and the
 * per-bucket cost is one log10 plus O(log bucket size) compares.
 * @param {Float32Array} xData
 * @param {Float32Array} yData
 * @param {number} xRef
 * @param {number} xMin
 * @param {number} xMax
 * @param {number} bucketWidth
 * @param {{ x: Float32Array; y: Float32Array }} [out]
 * @returns {{ x: Float32Array; y: Float32Array }}
 */
export function m4ByLogXFloat32(
	xData,
	yData,
	xRef,
	xMin,
	xMax,
	bucketWidth,
	out,
) {
	const n = xData.length;
	const w = bucketWidth;
	const valid = n > 0 && w > 0 && xMin > 0 && xMax > xMin;
	const kStart = valid ? logBucketIndex(xMin, w) : 0;
	// Buckets whose start lies below xMax, plus slack for log10 rounding,
	// four samples each, and the two continuity anchors.
	const numBuckets = valid ? Math.ceil(Math.log10(xMax) / w) - kStart + 2 : 0;
	const maxPoints = Math.max(4, numBuckets * 4 + 2);
	let xOut = out ? out.x : new Float32Array(maxPoints);
	let yOut = out ? out.y : new Float32Array(maxPoints);
	if (xOut.length < maxPoints) {
		xOut = new Float32Array(maxPoints);
		yOut = new Float32Array(maxPoints);
	}
	if (out) {
		out.x = xOut;
		out.y = yOut;
	}
	if (!valid || !(numBuckets > 0)) {
		return { x: xOut.subarray(0, 0), y: yOut.subarray(0, 0) };
	}

	let outIdx = 0;
	let i = findFirstGE(xData, 10 ** (kStart * w), xRef, n);

	// Leading continuity anchor, as in the linear walk — only if a log axis
	// can place it.
	if (i > 0) {
		let anchor = i - 1;
		while (anchor >= 0 && Number.isNaN(yData[anchor])) anchor--;
		if (anchor >= 0 && xData[anchor] + xRef > 0) {
			xOut[outIdx] = xData[anchor];
			yOut[outIdx] = yData[anchor];
			outIdx++;
		}
	}

	while (i < n) {
		const xi = xData[i] + xRef;
		if (!(xi > 0)) {
			i++;
			continue;
		}
		const k = logBucketIndex(xi, w);
		if (10 ** (k * w) >= xMax) break;
		const end = gallopFirstGE(xData, xRef, 10 ** ((k + 1) * w), i + 1, n);

		let lastIdx = -1;
		let minIdx = -1;
		let maxIdx = -1;
		for (let j = i; j < end; j++) {
			const y = yData[j];
			if (!Number.isNaN(y)) {
				if (minIdx === -1 || y < yData[minIdx]) minIdx = j;
				if (maxIdx === -1 || y > yData[maxIdx]) maxIdx = j;
				lastIdx = j;
			}
		}
		const firstIdx = i;
		i = end;
		if (minIdx === -1) continue;

		const start = !Number.isNaN(yData[firstIdx]) ? firstIdx : minIdx;
		// Same (first, min, max, last) shape as the linear walk, index-ordered.
		const inner1 = Math.min(minIdx, maxIdx);
		const inner2 = Math.max(minIdx, maxIdx);
		xOut[outIdx] = xData[start];
		yOut[outIdx] = yData[start];
		outIdx++;
		if (inner1 !== start && inner1 !== lastIdx) {
			xOut[outIdx] = xData[inner1];
			yOut[outIdx] = yData[inner1];
			outIdx++;
		}
		if (inner2 !== start && inner2 !== lastIdx && inner2 !== inner1) {
			xOut[outIdx] = xData[inner2];
			yOut[outIdx] = yData[inner2];
			outIdx++;
		}
		if (lastIdx !== start) {
			xOut[outIdx] = xData[lastIdx];
			yOut[outIdx] = yData[lastIdx];
			outIdx++;
		}
	}

	// Trailing continuity anchor: first non-NaN point at/after xMax.
	if (i < n) {
		let anchor = i;
		while (anchor < n && Number.isNaN(yData[anchor])) anchor++;
		if (anchor < n) {
			xOut[outIdx] = xData[anchor];
			yOut[outIdx] = yData[anchor];
			outIdx++;
		}
	}

	return { x: xOut.subarray(0, outIdx), y: yOut.subarray(0, outIdx) };
}

/**
 * M4 output split into NaN-free runs: flat (start, count) pairs into x/y.
 * @typedef {object} M4Runs
 * @property {Float32Array} x
 * @property {Float32Array} y
 * @property {number[]} runs
 */

// Segments this short gain nothing from M4; copying them skips a subarray
// view and a bucket scan each, which adds up for heavily gapped series.
const RAW_COPY_MAX = 4;

/**
 * Gap-preserving `m4ByXFloat32`: decimates each segment (a NaN-free run of a
 * series with monotonic x) on its own and concatenates the results, recording
 * where each segment's output starts so a line renderer can draw the runs
 * separately instead of bridging the gaps. The bucket grid is the same
 * world-0-anchored one for every segment, so results nest across octaves
 * exactly like the single-run path. Segments with a single sample are dropped
 * (they draw no line); segments outside `[xMin, xMax]` are skipped.
 *
 * With `log` set the segments go through `m4ByLogXFloat32` (`bucketWidth` in
 * decades, `xMin`/`xMax` > 0).
 * @param {Float32Array} xData
 * @param {Float32Array} yData
 * @param {readonly { start: number; end: number }[]} segments
 * @param {number} xRef
 * @param {number} xMin
 * @param {number} xMax
 * @param {number} bucketWidth
 * @param {{ x: Float32Array; y: Float32Array }} scratch
 * @returns {M4Runs}
 */
export function m4ByXSegmentsFloat32(
	xData,
	yData,
	segments,
	xRef,
	xMin,
	xMax,
	bucketWidth,
	scratch,
	log = false,
) {
	let xOut = new Float32Array(64);
	let yOut = new Float32Array(64);
	let len = 0;
	/** @type {number[]} */
	const runs = [];
	/** @param {number} extra */
	const reserve = (extra) => {
		if (len + extra <= xOut.length) return;
		let cap = xOut.length * 2;
		while (cap < len + extra) cap *= 2;
		const gx = new Float32Array(cap);
		const gy = new Float32Array(cap);
		gx.set(xOut.subarray(0, len));
		gy.set(yOut.subarray(0, len));
		xOut = gx;
		yOut = gy;
	};

	if (segments.length === 0 || bucketWidth <= 0 || !(xMax >= xMin)) {
		return { x: xOut.subarray(0, 0), y: yOut.subarray(0, 0), runs };
	}
	const first = findSegmentStartIndex(
		/** @type {{ start: number; end: number }[]} */ (segments),
		findLastLE(xData, xMin, xRef, 0),
	);
	for (let s = first; s < segments.length; s++) {
		const seg = segments[s];
		const count = seg.end - seg.start + 1;
		if (count < 2) continue;
		const segX0 = xData[seg.start] + xRef;
		const segX1 = xData[seg.end] + xRef;
		if (segX1 < xMin) continue;
		if (segX0 > xMax) break;

		const runStart = len;
		if (count <= RAW_COPY_MAX) {
			reserve(count);
			for (let i = seg.start; i <= seg.end; i++) {
				xOut[len] = xData[i];
				yOut[len] = yData[i];
				len++;
			}
		} else {
			// Clamp the window to the segment so the bucket walk stays local;
			// a segment that ends past the window still gets its in-segment
			// edge anchors from m4ByXFloat32.
			const lo = Math.max(xMin, segX0);
			let hi = Math.min(xMax, segX1);
			// Vertical run at a single x: widen to one bucket.
			if (hi <= lo) hi = log ? lo * 10 ** bucketWidth : lo + bucketWidth;
			const r = (log ? m4ByLogXFloat32 : m4ByXFloat32)(
				xData.subarray(seg.start, seg.end + 1),
				yData.subarray(seg.start, seg.end + 1),
				xRef,
				lo,
				hi,
				bucketWidth,
				scratch,
			);
			reserve(r.x.length);
			xOut.set(r.x, len);
			yOut.set(r.y, len);
			len += r.x.length;
		}
		if (len > runStart) runs.push(runStart, len - runStart);
	}
	return { x: xOut.subarray(0, len), y: yOut.subarray(0, len), runs };
}

/**
 * Merge an M4 level (bucket width `w`, world-0-anchored grid, index-ordered
 * output of `m4ByXFloat32` over the full data span) into the next-coarser
 * octave (`coarseWidth = 2 * w`). Exact: because the power-of-two grids nest,
 * each coarse bucket is the union of two fine buckets, and its
 * (first, min, max, last) samples are guaranteed to be among the up-to-eight
 * points the fine level kept — so the merged output equals a direct M4 pass
 * over the raw data at `coarseWidth`, at O(level size) instead of O(samples).
 *
 * Input must be NaN-free (m4 output always is) and contain no edge anchors
 * (full-span levels have none).
 *
 * With `log` set the level comes from `m4ByLogXFloat32` (widths in decades,
 * all x > 0) and buckets are split on its log-uniform edges.
 * @param {Float32Array} xData
 * @param {Float32Array} yData
 * @param {number} xRef
 * @param {number} coarseWidth
 * @returns {{ x: Float32Array; y: Float32Array }}
 */
export function m4MergeOctave(xData, yData, xRef, coarseWidth, log = false) {
	const n = xData.length;
	const xOut = new Float32Array(n);
	const yOut = new Float32Array(n);
	let out = 0;
	let i = 0;
	while (i < n) {
		const firstI = i;
		let lastI = i;
		let minI = i;
		let maxI = i;
		let j = i + 1;
		if (log) {
			const k = logBucketIndex(xData[i] + xRef, coarseWidth);
			const bEnd = 10 ** ((k + 1) * coarseWidth);
			while (j < n && xData[j] + xRef < bEnd) {
				if (yData[j] < yData[minI]) minI = j;
				if (yData[j] > yData[maxI]) maxI = j;
				lastI = j;
				j++;
			}
		} else {
			const b = Math.floor((xData[i] + xRef) / coarseWidth);
			while (j < n && Math.floor((xData[j] + xRef) / coarseWidth) === b) {
				if (yData[j] < yData[minI]) minI = j;
				if (yData[j] > yData[maxI]) maxI = j;
				lastI = j;
				j++;
			}
		}
		// Emit (first, min, max, last) deduplicated, in index order — same
		// per-bucket shape m4ByXFloat32 produces.
		const inner1 = Math.min(minI, maxI);
		const inner2 = Math.max(minI, maxI);
		xOut[out] = xData[firstI];
		yOut[out] = yData[firstI];
		out++;
		if (inner1 !== firstI && inner1 !== lastI) {
			xOut[out] = xData[inner1];
			yOut[out] = yData[inner1];
			out++;
		}
		if (inner2 !== firstI && inner2 !== lastI && inner2 !== inner1) {
			xOut[out] = xData[inner2];
			yOut[out] = yData[inner2];
			out++;
		}
		if (lastI !== firstI) {
			xOut[out] = xData[lastI];
			yOut[out] = yData[lastI];
			out++;
		}
		i = j;
	}
	return { x: xOut.subarray(0, out), y: yOut.subarray(0, out) };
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

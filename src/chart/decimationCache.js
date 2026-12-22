import { findLastLE } from "../utils/binarySearch.js";
import { fromScale, toScale } from "../utils/axisScale.js";
import {
	m4ByLogXFloat32,
	m4ByXFloat32,
	m4ByXSegmentsFloat32,
	m4MergeOctave,
} from "../utils/decimation.js";

/**
 * @typedef {object} DecimEntry
 * @property {number} bucketWidth In scale space: data units, or decades on a log x axis.
 * @property {number} qMin Covered window, in data units on either scale.
 * @property {number} qMax
 * @property {number} xRef
 * @property {Float32Array} xArr
 * @property {Float32Array} yArr
 * @property {number} count
 * @property {number[]} runs Flat (start, count) pairs of the NaN-free runs in xArr/yArr. Lines draw
 *   each run separately so a gap in the source stays a gap; an unsegmented
 *   series is the single run (0, count).
 * @property {WebGLBuffer | null} xBuf
 * @property {WebGLBuffer | null} yBuf
 */

/**
 * @typedef {object} DecimSlot
 * @property {DecimEntry | null} entry Entry served most recently (windowed scan or a pyramid level).
 * @property {DecimEntry | null} windowed Windowed scan result whose GL buffers are re-uploaded in place.
 * @property {Map<number, DecimEntry>} levels Full-span pyramid levels keyed by log2(bucketWidth); their coverage is
 *   infinite so pan/zoom re-entry at that octave never rescans raw data.
 */

/** Levels are ~4 floats per bucket, so this caps memory at a few 100KB. */
export const MAX_PYRAMID_LEVELS = 12;

/**
 * One slot per x scale: linear and log grids differ in bucket units and
 * anchoring, so their levels (keyed by log2 of the width) would collide, and
 * toggling an axis between the scales should not throw either pyramid away.
 * @typedef {object} DecimSlots
 * @property {DecimSlot | null} linear
 * @property {DecimSlot | null} log
 */

/**
 * Decimation results keyed by yData identity, then xData identity, then x
 * scale — two series sharing a y column but different x columns must not
 * evict each other's entry every frame.
 * @typedef {WeakMap<Float32Array, WeakMap<Float32Array, DecimSlots>>} DecimCache
 */

/**
 * Pixel-anchored M4 decimation with a result cache keyed by column identity.
 * `bucketDivisor = 3` is used for line decimation (sub-pixel buckets keep
 * the polyline visually identical), `1` for point decimation (one bucket per
 * pixel column emits the four extrema).
 *
 * The bucket width is quantized to the next-lower power of two (never coarser
 * than the pixel target). Combined with the world-0 grid anchor this keeps
 * bucket boundaries fixed while xRange varies within an octave, and nests
 * grids across octaves — so the chosen extrema stay put during smooth zoom
 * instead of re-bucketing (and visually jumping) every frame.
 *
 * With `interacting` set, a covering entry whose bucket width is within two
 * octaves of the ideal is served as-is: recomputing M4 over a large window
 * mid-gesture costs tens of ms and causes visible hitches, while a ≤4x
 * coarser grid is at most ~1.3px buckets for line decimation (divisor 3) and
 * a finer grid is exact. The settle redraw runs strict and recomputes.
 *
 * With `segments` (the series' NaN-free runs, more than one) each segment is
 * decimated on its own and the entry's `runs` record the boundaries, so a
 * gapped series is decimated without bridging its gaps. The segments must
 * belong to this exact (yData, xData) pair — they are not part of the key.
 *
 * With `xLog` the buckets are uniform in log10(x) (`m4ByLogXFloat32`): the
 * window, its padding/quantization, and the bucket width all live in scale
 * space (decades; `xRange` is the visible span in decades), which keeps the
 * pyramid and the octave-nesting argument intact. Entries still store their
 * covered window in data units, so the coverage check is scale-agnostic.
 * @param {WebGL2RenderingContext} gl
 * @param {DecimCache} cache
 * @param {{ x: Float32Array; y: Float32Array }} scratch
 * @param {Float32Array} xData
 * @param {Float32Array} yData
 * @param {number} xRef
 * @param {number} xAxisMin
 * @param {number} xAxisMax
 * @param {number} xRange
 * @param {number} numBuckets
 * @param {number} bucketDivisor
 * @param {readonly { start: number; end: number }[]} [segments]
 * @returns {DecimEntry}
 */
export function getOrComputeM4(
	gl,
	cache,
	scratch,
	xData,
	yData,
	xRef,
	xAxisMin,
	xAxisMax,
	xRange,
	numBuckets,
	bucketDivisor,
	interacting = false,
	segments,
	xLog = false,
) {
	const segmented = segments !== undefined && segments.length > 1;
	// Pad the computed window so panning within ±½ viewport reuses the result.
	const pad = xRange * 0.5;
	const decimMin = toScale(xAxisMin, xLog) - pad;
	const decimMax = toScale(xAxisMax, xLog) + pad;
	// Quantize the window edges to a power-of-two step; qMin/qMax are then
	// exact multiples of bucketWidth, so the grid-start snap in m4 is drift-free.
	const q = 2 ** Math.floor(Math.log2(xRange / 8));
	const qMin = fromScale(Math.floor(decimMin / q) * q, xLog);
	const qMax = fromScale(Math.ceil(decimMax / q) * q, xLog);
	const bucketWidth =
		2 ** Math.floor(Math.log2(xRange / (numBuckets * bucketDivisor)));

	// Reuse the cached result as long as it was computed at the same grid and
	// still covers the visible window — pan and zoom-in within an octave hit;
	// recompute only when the viewport leaves the cached window or the bucket
	// width crosses an octave.
	let byX = cache.get(yData);
	if (!byX) {
		byX = new WeakMap();
		cache.set(yData, byX);
	}
	let slots = byX.get(xData);
	if (!slots) {
		slots = { linear: null, log: null };
		byX.set(xData, slots);
	}
	let slot = xLog ? slots.log : slots.linear;
	if (!slot) {
		slot = { entry: null, windowed: null, levels: new Map() };
		if (xLog) slots.log = slot;
		else slots.linear = slot;
	}

	const prev = slot.entry;
	if (
		prev &&
		prev.xRef === xRef &&
		prev.qMin <= xAxisMin &&
		prev.qMax >= xAxisMax &&
		(prev.bucketWidth === bucketWidth ||
			(interacting &&
				prev.bucketWidth <= bucketWidth * 4 &&
				prev.bucketWidth >= bucketWidth / 4))
	) {
		return prev;
	}

	// Pyramid level for this octave? Levels cover the full span, so any pan
	// or zoom re-entry at their bucket width is free.
	const levelKey = Math.round(Math.log2(bucketWidth));
	const exact = slot.levels.get(levelKey);
	if (exact && exact.xRef === xRef) {
		slot.entry = exact;
		return exact;
	}
	if (interacting) {
		for (const d of [-1, 1, -2, 2]) {
			const near = slot.levels.get(levelKey + d);
			if (near && near.xRef === xRef) {
				slot.entry = near;
				return near;
			}
		}
	}

	const n = xData.length;
	if (n > 0) {
		// Derive the level by merging up from a stored finer level —
		// O(level size) instead of a raw-data scan (zoom-out fast path).
		for (let k = 1; k <= 3; k++) {
			const finer = slot.levels.get(levelKey - k);
			if (!finer || finer.xRef !== xRef) continue;
			let cur = finer;
			for (let step = levelKey - k + 1; step <= levelKey; step++) {
				const w = 2 ** step;
				const merged = mergeRunsOctave(cur, xRef, w, xLog);
				cur = storePyramidLevel(
					gl,
					slot,
					step,
					w,
					xRef,
					merged.x,
					merged.y,
					merged.runs,
				);
			}
			slot.entry = cur;
			return cur;
		}

		// When the requested window already spans most of the data, extend the
		// scan to the full span and keep the result as a pyramid level. A log
		// axis can only place x > 0, so its span starts at the first such
		// sample (x is sorted; with none, the span is empty and NaN skips this).
		const spanMin = xData[xLog ? findLastLE(xData, 0, xRef, -1) + 1 : 0] + xRef;
		const spanMax = xData[n - 1] + xRef;
		const spanScale = toScale(spanMax, xLog) - toScale(spanMin, xLog);
		const qScale = toScale(qMax, xLog) - toScale(qMin, xLog);
		if (qScale >= 0.5 * spanScale) {
			const full = scanM4(
				xData,
				yData,
				segmented ? segments : undefined,
				xRef,
				spanMin,
				spanMax,
				bucketWidth,
				scratch,
				xLog,
			);
			const level = storePyramidLevel(
				gl,
				slot,
				levelKey,
				bucketWidth,
				xRef,
				full.x,
				full.y,
				full.runs,
			);
			slot.entry = level;
			return level;
		}
	}

	const {
		x: dx,
		y: dy,
		runs,
	} = scanM4(
		xData,
		yData,
		segmented ? segments : undefined,
		xRef,
		qMin,
		qMax,
		bucketWidth,
		scratch,
		xLog,
	);
	// Copy into entry-owned buffers so the cache retains stable arrays;
	// `subarray` returned by m4 shares the underlying scratch buffer.
	const xArr = new Float32Array(dx.length);
	const yArr = new Float32Array(dy.length);
	xArr.set(dx);
	yArr.set(dy);

	let xBuf = slot.windowed?.xBuf ?? null;
	let yBuf = slot.windowed?.yBuf ?? null;
	if (!xBuf) xBuf = gl.createBuffer();
	if (!yBuf) yBuf = gl.createBuffer();
	if (xBuf) {
		gl.bindBuffer(gl.ARRAY_BUFFER, xBuf);
		gl.bufferData(gl.ARRAY_BUFFER, xArr, gl.DYNAMIC_DRAW);
	}
	if (yBuf) {
		gl.bindBuffer(gl.ARRAY_BUFFER, yBuf);
		gl.bufferData(gl.ARRAY_BUFFER, yArr, gl.DYNAMIC_DRAW);
	}
	/** @type {DecimEntry} */
	const entry = {
		bucketWidth,
		qMin,
		qMax,
		xRef,
		xArr,
		yArr,
		count: xArr.length,
		runs,
		xBuf,
		yBuf,
	};
	slot.windowed = entry;
	slot.entry = entry;
	return entry;
}

/**
 * Copy an M4 result into a full-span pyramid level with its own GL buffers
 * and infinite coverage, evicting the finest level when over the cap.
 * @param {WebGL2RenderingContext} gl
 * @param {DecimSlot} slot
 * @param {number} levelKey
 * @param {number} bucketWidth
 * @param {number} xRef
 * @param {Float32Array} dx
 * @param {Float32Array} dy
 * @param {number[]} runs
 * @returns {DecimEntry}
 */
export function storePyramidLevel(
	gl,
	slot,
	levelKey,
	bucketWidth,
	xRef,
	dx,
	dy,
	runs,
) {
	const xArr = new Float32Array(dx.length);
	const yArr = new Float32Array(dy.length);
	xArr.set(dx);
	yArr.set(dy);
	const xBuf = gl.createBuffer();
	const yBuf = gl.createBuffer();
	if (xBuf) {
		gl.bindBuffer(gl.ARRAY_BUFFER, xBuf);
		gl.bufferData(gl.ARRAY_BUFFER, xArr, gl.DYNAMIC_DRAW);
	}
	if (yBuf) {
		gl.bindBuffer(gl.ARRAY_BUFFER, yBuf);
		gl.bufferData(gl.ARRAY_BUFFER, yArr, gl.DYNAMIC_DRAW);
	}
	/** @type {DecimEntry} */
	const level = {
		bucketWidth,
		qMin: -Infinity,
		qMax: Infinity,
		xRef,
		xArr,
		yArr,
		count: xArr.length,
		runs,
		xBuf,
		yBuf,
	};
	slot.levels.set(levelKey, level);
	if (slot.levels.size > MAX_PYRAMID_LEVELS) {
		let finest = Infinity;
		for (const key of slot.levels.keys()) if (key < finest) finest = key;
		const evicted = slot.levels.get(finest);
		slot.levels.delete(finest);
		if (evicted) {
			gl.deleteBuffer(evicted.xBuf);
			gl.deleteBuffer(evicted.yBuf);
		}
	}
	return level;
}

/**
 * M4 scan over the whole series, or per segment when `segments` is set.
 * @param {Float32Array} xData
 * @param {Float32Array} yData
 * @param {readonly { start: number; end: number }[] | undefined} segments
 * @param {number} xRef
 * @param {number} xMin
 * @param {number} xMax
 * @param {number} bucketWidth
 * @param {{ x: Float32Array; y: Float32Array }} scratch
 * @param {boolean} log
 * @returns {{ x: Float32Array; y: Float32Array; runs: number[] }}
 */
function scanM4(
	xData,
	yData,
	segments,
	xRef,
	xMin,
	xMax,
	bucketWidth,
	scratch,
	log,
) {
	if (segments) {
		return m4ByXSegmentsFloat32(
			xData,
			yData,
			segments,
			xRef,
			xMin,
			xMax,
			bucketWidth,
			scratch,
			log,
		);
	}
	const r = (log ? m4ByLogXFloat32 : m4ByXFloat32)(
		xData,
		yData,
		xRef,
		xMin,
		xMax,
		bucketWidth,
		scratch,
	);
	return { x: r.x, y: r.y, runs: [0, r.x.length] };
}

/**
 * `m4MergeOctave` applied run by run, so merged buckets never span a gap.
 * @param {DecimEntry} level
 * @param {number} xRef
 * @param {number} coarseWidth
 * @param {boolean} log
 * @returns {{ x: Float32Array; y: Float32Array; runs: number[] }}
 */
function mergeRunsOctave(level, xRef, coarseWidth, log) {
	const { runs } = level;
	if (runs.length <= 2) {
		const m = m4MergeOctave(level.xArr, level.yArr, xRef, coarseWidth, log);
		return { x: m.x, y: m.y, runs: [0, m.x.length] };
	}
	const x = new Float32Array(level.count);
	const y = new Float32Array(level.count);
	/** @type {number[]} */
	const out = [];
	let len = 0;
	for (let r = 0; r < runs.length; r += 2) {
		const start = runs[r];
		const end = start + runs[r + 1];
		const m = m4MergeOctave(
			level.xArr.subarray(start, end),
			level.yArr.subarray(start, end),
			xRef,
			coarseWidth,
			log,
		);
		x.set(m.x, len);
		y.set(m.y, len);
		out.push(len, m.x.length);
		len += m.x.length;
	}
	return { x: x.subarray(0, len), y: y.subarray(0, len), runs: out };
}

/**
 * Free every GL buffer cached for the (yData, xData) pair — windowed entries
 * and all pyramid levels of both scales — and forget the slots. Called when a series' columns
 * leave the renderer; the WeakMap alone would drop the JS objects but leave
 * the GPU memory to whenever the GC finalizes the buffer handles.
 * @param {WebGL2RenderingContext} gl
 * @param {DecimCache} cache
 * @param {Float32Array} xData
 * @param {Float32Array} yData
 * @returns {void}
 */
export function releaseDecimSlot(gl, cache, xData, yData) {
	const byX = cache.get(yData);
	const slots = byX?.get(xData);
	if (!byX || !slots) return;
	// `entry` always aliases the windowed entry or a level, so these two
	// cover every buffer the slot owns.
	/** @param {DecimEntry | null} e */
	const free = (e) => {
		if (!e) return;
		gl.deleteBuffer(e.xBuf);
		gl.deleteBuffer(e.yBuf);
	};
	for (const slot of [slots.linear, slots.log]) {
		if (!slot) continue;
		free(slot.windowed);
		for (const level of slot.levels.values()) free(level);
	}
	byX.delete(xData);
}

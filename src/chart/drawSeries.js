/**
 * Pure draw helpers for the WebGL renderer core.
 *
 * `drawOverlay` renders the background / grid / spines / ticks group buffer
 * prepared via `buildOverlay`. `drawSeriesLines` renders series lines as
 * instanced triangle capsules: each segment is expanded to a screen-space
 * quad in the vertex shader (six vertices per instance via `gl_VertexID`)
 * and shaded with a capsule SDF, which gives antialiasing, real stroke
 * widths, round joins, and dash patterns. Native `gl.LINES`/`LINE_STRIP` is
 * only used for 1px overlay primitives — driver line width is capped at 1px
 * on most platforms (ANGLE/D3D, core profiles), so series lines never go
 * through it. `drawSeriesPoints` renders markers via `gl.POINTS`; line and
 * point decimation share the M4 cache logic in `getOrComputeM4`.
 */

import { findFirstGE, findLastLE } from "../utils/binarySearch.js";
import { dashScale, highlightedLineWidth } from "../utils/lineWidth.js";
/** @import { GLStateCache } from "./GLStateCache.js" */
import { getOrComputeM4 } from "./decimationCache.js";
/** @import { DecimCache, DecimEntry } from "./decimationCache.js" */

/**
 * @typedef {object} SegParams
 * @property {Float32Array} xData Column identities: the cache is keyed per series id, and a series can
 *   be re-pointed at different columns (x column switch, column removal
 *   shifting indices) while every numeric field below stays the same.
 * @property {Float32Array} yData
 * @property {number} xRange
 * @property {number} yRange
 * @property {boolean} xLog
 * @property {boolean} yLog
 * @property {number} chartWidth
 * @property {number} chartHeight
 * @property {number} dpr
 * @property {number} totalLineSegs
 * @property {number} rangesLen
 * @property {number} firstStart
 */

/**
 * @typedef {object} DrawRange
 * @property {number} start
 * @property {number} count
 */

/**
 * @typedef {object} SeriesDrawBundle
 * @property {Float32Array} xData
 * @property {Float32Array} yData
 * @property {number} xRef
 * @property {number} yRef
 * @property {number} xAxisMin
 * @property {number} xAxisMax
 * @property {number} xRange Visible span in scale space: data units, or decades on a log axis.
 * @property {number} yRange
 * @property {boolean} xLog
 * @property {boolean} yLog
 * @property {number} chartWidth
 * @property {number} chartHeight
 * @property {{ top: number; right: number; bottom: number; left: number }} padding
 * @property {number} height
 * @property {number} dpr
 * @property {number} xScale Data → device-px transform, shared by both programs.
 * @property {number} xOff
 * @property {number} yScale
 * @property {number} yOff
 * @property {number[]} lineColorRgba
 * @property {number[]} pointColorRgba
 * @property {number[]} plotBgRgba
 * @property {boolean} isHighlighted
 * @property {boolean} isMonotonic
 * @property {{ start: number; end: number }[]} cachedSegments
 * @property {DrawRange[]} drawRanges
 * @property {WebGLBuffer} xBuffer
 * @property {WebGLBuffer} yBuffer
 * @property {number} sliceStart
 * @property {number} sliceEnd
 * @property {"solid" | "dashed" | "dotted" | "none"} lineStyle
 * @property {"circle" | "square" | "cross" | "none"} pointStyle
 * @property {number} lineWidth CSS px.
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
 */

/**
 * Bind consecutive column samples as per-instance segment endpoints: with a
 * 4-byte stride and divisor 1, instance `i` reads `data[start + i]` for the
 * segment start and `data[start + i + 1]` for the end — no geometry buffer
 * is built; the raw column buffers are read twice at a one-float offset.
 * @param {GLStateCache} st
 * @param {WebGLBuffer} xBuf
 * @param {WebGLBuffer} yBuf
 * @param {number} startIndex
 * @returns {void}
 */
function bindColumnSegments(st, xBuf, yBuf, startIndex) {
	const { gl } = st;
	const lineLocs = st.lineLocs;
	if (!lineLocs) return;
	const byteOff = startIndex * 4;
	gl.bindBuffer(gl.ARRAY_BUFFER, xBuf);
	st.enableAttrib(lineLocs.x0Loc, 1);
	gl.vertexAttribPointer(lineLocs.x0Loc, 1, gl.FLOAT, false, 4, byteOff);
	st.enableAttrib(lineLocs.x1Loc, 1);
	gl.vertexAttribPointer(lineLocs.x1Loc, 1, gl.FLOAT, false, 4, byteOff + 4);
	gl.bindBuffer(gl.ARRAY_BUFFER, yBuf);
	st.enableAttrib(lineLocs.y0Loc, 1);
	gl.vertexAttribPointer(lineLocs.y0Loc, 1, gl.FLOAT, false, 4, byteOff);
	st.enableAttrib(lineLocs.y1Loc, 1);
	gl.vertexAttribPointer(lineLocs.y1Loc, 1, gl.FLOAT, false, 4, byteOff + 4);
}

/**
 * @param {GLStateCache} st
 * @param {SeriesDrawBundle} bundle
 * @param {DecimCache} lineDecimCache
 * @param {{ x: Float32Array; y: Float32Array }} scratch
 * @param {number} numBuckets
 * @param {boolean} isInteracting
 * @returns {void}
 */
function drawDecimatedLines(
	st,
	bundle,
	lineDecimCache,
	scratch,
	numBuckets,
	isInteracting,
) {
	const { gl } = st;
	const entry = getOrComputeM4(
		gl,
		lineDecimCache,
		scratch,
		bundle.xData,
		bundle.yData,
		bundle.xRef,
		bundle.xAxisMin,
		bundle.xAxisMax,
		bundle.xRange,
		numBuckets,
		3,
		isInteracting,
		bundle.cachedSegments,
		bundle.xLog,
	);
	if (!entry.xBuf || !entry.yBuf) return;

	const runs = entry.runs;
	for (let r = 0; r < runs.length; r += 2) {
		const count = runs[r + 1];
		if (count < 2) continue;
		bindColumnSegments(st, entry.xBuf, entry.yBuf, runs[r]);
		gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, count - 1);
	}
}

/**
 * @param {GLStateCache} st
 * @param {SeriesDrawBundle} bundle
 * @returns {void}
 */
function drawPlainLines(st, bundle) {
	const { gl } = st;
	for (const seg of bundle.drawRanges) {
		if (seg.count < 2) continue;
		bindColumnSegments(st, bundle.xBuffer, bundle.yBuffer, seg.start);
		gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, seg.count - 1);
	}
}

// Reusable scratch for per-range step counts. Cleared/resized in place each
// call to avoid allocating a fresh array per dashed-line series per frame.
/** @type {number[]} */
const STEPS_SCRATCH = [];

// Floats per dashed-line instance: x0, y0, x1, y1, cumulative start distance.
const DASH_FLOATS = 5;
const DASH_STRIDE = DASH_FLOATS * 4;

// Upper bound on instances contributed by a single draw range; longer ranges
// are strided down to it, since a dash shorter than a pixel is invisible.
const DASH_MAX_SEGS_PER_RANGE = 4000;

/**
 * Picks a stride per draw range so no range contributes more than ~4000
 * instances, writes it into STEPS_SCRATCH, and returns the total instance
 * count. Must run before `buildDashInstances`, which reads the same scratch.
 * @param {readonly DrawRange[]} drawRanges
 * @returns {number}
 */
export function computeDashSteps(drawRanges) {
	STEPS_SCRATCH.length = drawRanges.length;
	let totalLineSegs = 0;
	for (let i = 0; i < drawRanges.length; i++) {
		const n = Math.max(0, drawRanges[i].count - 1);
		const step = Math.max(1, Math.floor(n / DASH_MAX_SEGS_PER_RANGE));
		STEPS_SCRATCH[i] = step;
		totalLineSegs += Math.ceil(n / step);
	}
	return totalLineSegs;
}

/**
 * Everything the packed instance buffer depends on. Built once and used both
 * to compare against the previous frame and to record the new state, so the
 * field list cannot drift between the two.
 * @param {SeriesDrawBundle} bundle
 * @param {number} totalLineSegs
 * @returns {SegParams}
 */
export function dashCacheParams(bundle, totalLineSegs) {
	return {
		xData: bundle.xData,
		yData: bundle.yData,
		xRange: bundle.xRange,
		yRange: bundle.yRange,
		xLog: bundle.xLog,
		yLog: bundle.yLog,
		chartWidth: bundle.chartWidth,
		chartHeight: bundle.chartHeight,
		dpr: bundle.dpr,
		totalLineSegs,
		rangesLen: bundle.drawRanges.length,
		firstStart: bundle.drawRanges[0]?.start ?? 0,
	};
}

/**
 * Pan is a pure translation, so xRange/yRange are unchanged and this hits
 * every frame. Zoom does change them, but that miss is amortized over the many
 * frames that follow. Exact `===` is deliberate rather than an epsilon
 * comparison: panning preserves the range exactly in floating point, so there
 * is nothing to tolerate.
 * @param {SegParams | undefined} a
 * @param {SegParams} b
 * @returns {boolean}
 */
export function dashParamsEqual(a, b) {
	return (
		a !== undefined &&
		a.xData === b.xData &&
		a.yData === b.yData &&
		a.xRange === b.xRange &&
		a.yRange === b.yRange &&
		a.xLog === b.xLog &&
		a.yLog === b.yLog &&
		a.chartWidth === b.chartWidth &&
		a.chartHeight === b.chartHeight &&
		a.dpr === b.dpr &&
		a.totalLineSegs === b.totalLineSegs &&
		a.rangesLen === b.rangesLen &&
		a.firstStart === b.firstStart
	);
}

/**
 * Packs one instance per dash segment as (x0, y0, x1, y1, cumulative distance).
 * The distance runs in device pixels along each range so the fragment shader
 * can phase the dash pattern; it restarts at every range because a gap breaks
 * the line anyway — and after a sample a log axis cannot place (<= 0), which
 * the shader drops like a gap.
 *
 * Pure and GL-free, which is what makes it testable in isolation.
 * @param {SeriesDrawBundle} bundle
 * @param {number} totalLineSegs
 * @returns {Float32Array}
 */
export function buildDashInstances(bundle, totalLineSegs) {
	const {
		drawRanges,
		xData,
		yData,
		xRef,
		yRef,
		xRange,
		yRange,
		xLog,
		yLog,
		chartWidth,
		chartHeight,
		dpr,
	} = bundle;
	const out = new Float32Array(totalLineSegs * DASH_FLOATS);
	const scaleX = (chartWidth * dpr) / xRange;
	const scaleY = (chartHeight * dpr) / yRange;

	let outIdx = 0;
	for (let rIdx = 0; rIdx < drawRanges.length; rIdx++) {
		const r = drawRanges[rIdx];
		const step = STEPS_SCRATCH[rIdx];
		let cumDist = 0;
		const n = r.count - 1;
		for (let i = 0; i < n; i += step) {
			const ai = r.start + i;
			let bi = ai + step;
			if (bi > r.start + n) bi = r.start + n;

			const ax = xData[ai];
			const ay = yData[ai];
			const bx = xData[bi];
			const by = yData[bi];
			const off = outIdx * DASH_FLOATS;
			out[off] = ax;
			out[off + 1] = ay;
			out[off + 2] = bx;
			out[off + 3] = by;
			out[off + 4] = cumDist;
			const dx = xLog ? Math.log10(xRef + bx) - Math.log10(xRef + ax) : bx - ax;
			const dy = yLog ? Math.log10(yRef + by) - Math.log10(yRef + ay) : by - ay;
			const d = Math.sqrt((dx * scaleX) ** 2 + (dy * scaleY) ** 2);
			cumDist = Number.isFinite(d) ? cumDist + d : 0;
			outIdx++;
		}
	}
	return out;
}

/**
 * Points the five per-instance attributes at the packed buffer.
 * @param {GLStateCache} st
 * @param {NonNullable<GLStateCache["lineLocs"]>} lineLocs
 * @returns {void}
 */
function bindDashAttributes(st, lineLocs) {
	const { gl } = st;
	const locs = [
		lineLocs.x0Loc,
		lineLocs.y0Loc,
		lineLocs.x1Loc,
		lineLocs.y1Loc,
		lineLocs.dist0Loc,
	];
	for (let i = 0; i < locs.length; i++) {
		st.enableAttrib(locs[i], 1);
		gl.vertexAttribPointer(locs[i], 1, gl.FLOAT, false, DASH_STRIDE, i * 4);
	}
}

/**
 * @param {GLStateCache} st
 * @param {SeriesDrawBundle} bundle
 * @param {Map<string, WebGLBuffer>} segBuffersRef
 * @param {Map<string, SegParams>} segParamsRef
 * @param {string} segBufferKey
 * @returns {void}
 */
function drawDashedLines(
	st,
	bundle,
	segBuffersRef,
	segParamsRef,
	segBufferKey,
) {
	const { gl, lineLocs } = st;
	if (!lineLocs) return;

	const totalLineSegs = computeDashSteps(bundle.drawRanges);
	if (totalLineSegs === 0) return;

	let segBuffer = segBuffersRef.get(segBufferKey);
	if (!segBuffer) {
		const b = gl.createBuffer();
		if (!b) return;
		segBuffer = b;
		segBuffersRef.set(segBufferKey, segBuffer);
	}

	const params = dashCacheParams(bundle, totalLineSegs);
	gl.bindBuffer(gl.ARRAY_BUFFER, segBuffer);
	if (!dashParamsEqual(segParamsRef.get(segBufferKey), params)) {
		gl.bufferData(
			gl.ARRAY_BUFFER,
			buildDashInstances(bundle, totalLineSegs),
			gl.STREAM_DRAW,
		);
		segParamsRef.set(segBufferKey, params);
	}

	bindDashAttributes(st, lineLocs);
	gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, totalLineSegs);
}

/**
 * @param {GLStateCache} st
 * @param {SeriesDrawBundle} bundle
 * @param {DecimCache} lineDecimCache
 * @param {{ x: Float32Array; y: Float32Array }} lineDecimScratch
 * @param {Map<string, WebGLBuffer>} segBuffersRef
 * @param {Map<string, SegParams>} segParamsRef
 * @param {string} segBufferKey
 * @returns {void}
 */
export function drawSeriesLines(
	st,
	bundle,
	lineDecimCache,
	lineDecimScratch,
	segBuffersRef,
	segParamsRef,
	segBufferKey,
	isInteracting = false,
) {
	if (bundle.lineStyle === "none") return;
	const lineLocs = st.lineLocs;
	if (!lineLocs) return;

	st.useLine();
	st.lpSetXScaleOff(bundle.xScale, bundle.xOff);
	st.lpSetYScaleOff(bundle.yScale, bundle.yOff);
	st.lpSetLogRef(
		bundle.xLog ? 1 : 0,
		bundle.yLog ? 1 : 0,
		bundle.xLog ? bundle.xRef : 0,
		bundle.yLog ? bundle.yRef : 0,
	);
	const c = bundle.lineColorRgba;
	st.lpSetColor(c[0], c[1], c[2], 1.0);
	const width = bundle.lineWidth;
	st.lpSetWidth(
		(bundle.isHighlighted ? highlightedLineWidth(width) : width) * bundle.dpr,
	);

	if (bundle.lineStyle === "solid") {
		st.lpSetDash(0, 0);
		st.disableAttribConst1(lineLocs.dist0Loc, 0);

		// M4 decimation: only when the visible slice is denser than 4 samples
		// per device pixel. Output preserves per-bucket (first,min,max,last) so
		// vertical extrema survive the downsample; gapped series decimate per
		// segment so the gaps stay open. On a log x axis the buckets are
		// uniform in log10(x), so they stay pixel-sized (a log y axis needs
		// nothing: min/max survive any monotonic transform).
		const chartWidthPx = bundle.chartWidth * bundle.dpr;
		const numBuckets = Math.max(8, Math.ceil(chartWidthPx));
		const visibleCount = bundle.sliceEnd - bundle.sliceStart + 1;
		const useDecim = bundle.isMonotonic && visibleCount > numBuckets * 4;

		if (useDecim) {
			drawDecimatedLines(
				st,
				bundle,
				lineDecimCache,
				lineDecimScratch,
				numBuckets,
				isInteracting,
			);
		} else {
			drawPlainLines(st, bundle);
		}
	} else {
		const unit = dashScale(width) * bundle.dpr;
		if (bundle.lineStyle === "dashed") {
			st.lpSetDash(8 * unit, 6 * unit);
		} else {
			st.lpSetDash(2 * unit, 4 * unit);
		}
		drawDashedLines(st, bundle, segBuffersRef, segParamsRef, segBufferKey);
	}
}

/**
 * @param {GLStateCache} st
 * @param {SeriesDrawBundle} bundle
 * @param {DecimCache} pointDecimCache
 * @param {{ x: Float32Array; y: Float32Array }} pointDecimScratch
 * @param {boolean} isInteracting
 * @returns {void}
 */
export function drawSeriesPoints(
	st,
	bundle,
	pointDecimCache,
	pointDecimScratch,
	isInteracting,
) {
	if (bundle.pointStyle === "none") return;

	const { gl, locs } = st;
	st.useMain();
	const visibleCount = bundle.sliceEnd - bundle.sliceStart + 1;
	const chartWidthPx = bundle.chartWidth * bundle.dpr;
	const pixelDensity = visibleCount / Math.max(1, chartWidthPx);

	const c = bundle.pointColorRgba;
	const baseSize = (bundle.isHighlighted ? 8.0 : 6.0) * bundle.dpr;
	const pStyle =
		bundle.pointStyle === "circle" ? 0 : bundle.pointStyle === "square" ? 1 : 2;
	st.setStyle(pStyle);

	st.disableAttribConst2(locs.otherLoc, 0, 0);
	st.disableAttribConst1(locs.tLoc, 0);
	st.disableAttribConst1(locs.distStartLoc, 0);

	// M4 point decimation: per X-pixel bucket emit (first,min,max,last) so
	// Y-extrema survive. Only used during interaction (pan/zoom) where the
	// visible density exceeds one sample per device pixel.
	let useDecim = false;
	/** @type {DecimEntry | null} */
	let decimEntry = null;
	let decimDrawStart = 0;
	let decimDrawCount = 0;
	if (isInteracting && bundle.isMonotonic && pixelDensity > 1) {
		const numBuckets = Math.max(8, Math.ceil(chartWidthPx));
		const entry = getOrComputeM4(
			gl,
			pointDecimCache,
			pointDecimScratch,
			bundle.xData,
			bundle.yData,
			bundle.xRef,
			bundle.xAxisMin,
			bundle.xAxisMax,
			bundle.xRange,
			numBuckets,
			1,
			isInteracting,
			undefined,
			bundle.xLog,
		);
		if (entry.xBuf && entry.yBuf && entry.count >= 1) {
			const xArr = entry.xArr;
			const cnt = entry.count;
			const lowIdx = findLastLE(xArr, bundle.xAxisMin, bundle.xRef, 0);
			const highIdx = findFirstGE(xArr, bundle.xAxisMax, bundle.xRef, cnt - 1);
			const dStart = Math.max(0, lowIdx > 0 ? lowIdx - 1 : 0);
			const dEnd = Math.min(cnt - 1, highIdx < cnt - 1 ? highIdx + 1 : highIdx);
			if (dEnd >= dStart) {
				useDecim = true;
				decimEntry = entry;
				decimDrawStart = dStart;
				decimDrawCount = dEnd - dStart + 1;
			}
		}
	}

	if (useDecim && decimEntry) {
		gl.bindBuffer(gl.ARRAY_BUFFER, /** @type {WebGLBuffer} */ (decimEntry.xBuf));
		st.enableAttrib(locs.xLoc);
		gl.vertexAttribPointer(locs.xLoc, 1, gl.FLOAT, false, 0, 0);
		gl.bindBuffer(gl.ARRAY_BUFFER, /** @type {WebGLBuffer} */ (decimEntry.yBuf));
		st.enableAttrib(locs.yLoc);
		gl.vertexAttribPointer(locs.yLoc, 1, gl.FLOAT, false, 0, 0);
	} else {
		gl.bindBuffer(gl.ARRAY_BUFFER, bundle.xBuffer);
		st.enableAttrib(locs.xLoc);
		gl.vertexAttribPointer(locs.xLoc, 1, gl.FLOAT, false, 0, 0);
		gl.bindBuffer(gl.ARRAY_BUFFER, bundle.yBuffer);
		st.enableAttrib(locs.yLoc);
		gl.vertexAttribPointer(locs.yLoc, 1, gl.FLOAT, false, 0, 0);
	}

	const bg = bundle.plotBgRgba;
	st.setColor(bg[0], bg[1], bg[2], 1.0);
	st.setPointSize(baseSize + (pStyle === 2 ? 3.0 : 2.0) * bundle.dpr);
	if (useDecim) {
		gl.drawArrays(gl.POINTS, decimDrawStart, decimDrawCount);
	} else {
		for (const seg of bundle.drawRanges) {
			if (seg.count >= 1) gl.drawArrays(gl.POINTS, seg.start, seg.count);
		}
	}

	st.setColor(c[0], c[1], c[2], 1.0);
	st.setPointSize(baseSize);
	if (useDecim) {
		gl.drawArrays(gl.POINTS, decimDrawStart, decimDrawCount);
	} else {
		for (const seg of bundle.drawRanges) {
			if (seg.count >= 1) gl.drawArrays(gl.POINTS, seg.start, seg.count);
		}
	}
}

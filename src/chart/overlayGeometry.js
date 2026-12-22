/**
 * Pure vertex-buffer writers for the overlay primitives drawn by
 * WebGLRenderer.buildOverlay. Each helper appends its geometry to a packed
 * Float32Array starting at the supplied write index and returns the next
 * write index, so the caller can sum vertex counts and push draw groups
 * while the geometry itself stays testable in isolation.
 */

import { axisFraction } from "../utils/axisScale.js";
import { DEFAULT_GUTTER_TOTAL } from "./axisGutters.js";

/**
 * @typedef {object} Padding
 * @property {number} left
 * @property {number} right
 * @property {number} top
 * @property {number} bottom
 */

/**
 * @typedef {object} GridAxis
 * @property {readonly number[]} ticks
 * @property {readonly number[]} [minorTicks] Log axes: unlabelled ticks between the labelled ones.
 * @property {boolean} [log]
 * @property {number} min
 * @property {number} max
 * @property {boolean} showGrid
 */

/**
 * @typedef {object} ZeroLineAxis
 * @property {number} min
 * @property {number} max
 * @property {boolean} showGrid
 * @property {readonly string[]} [categoryLabels]
 */

/**
 * @typedef {object} XAxisLine
 * @property {readonly number[]} ticks
 * @property {readonly number[]} [minorTicks]
 * @property {boolean} [log]
 * @property {number} min
 * @property {number} max
 */

/**
 * @typedef {object} XAxisMetric
 * @property {number} cumulativeOffset
 */

/**
 * @typedef {object} YAxisLine
 * @property {string} id
 * @property {readonly number[]} ticks
 * @property {readonly number[]} [minorTicks]
 * @property {boolean} [log]
 * @property {number} min
 * @property {number} max
 * @property {"left" | "right"} position
 */

/**
 * @typedef {object} YAxisGutter
 * @property {number} total
 */

const ARROW_SIZE = 6;
/** Minor (log) tick marks are drawn at this fraction of a major's length. */
const MINOR_TICK_RATIO = 0.5;

/**
 * 0..1 position of tick `t` on the axis, or -1 when it is off the axis.
 * @param {number} t
 * @param {{ min: number; max: number; log?: boolean }} axis
 * @returns {number}
 */
function tickFraction(t, axis) {
	const f = axisFraction(t, axis.min, axis.max, axis.log === true);
	return f >= 0 && f <= 1 ? f : -1;
}

/**
 * Append the plot-background quad (two triangles, 6 vertices) covering the
 * plot area, with all coordinates pre-multiplied by `dpr` so the renderer
 * can blit straight to the device pixel grid.
 * @param {Float32Array} buf
 * @param {number} p
 * @param {Padding} pad
 * @param {number} cw
 * @param {number} ch
 * @param {number} dpr
 * @returns {number}
 */
export function writeBackgroundQuad(buf, p, pad, cw, ch, dpr) {
	const x0 = pad.left * dpr;
	const y0 = pad.top * dpr;
	const x1 = (pad.left + cw) * dpr;
	const y1 = (pad.top + ch) * dpr;
	buf[p++] = x0;
	buf[p++] = y0;
	buf[p++] = x1;
	buf[p++] = y0;
	buf[p++] = x0;
	buf[p++] = y1;
	buf[p++] = x1;
	buf[p++] = y0;
	buf[p++] = x1;
	buf[p++] = y1;
	buf[p++] = x0;
	buf[p++] = y1;
	return p;
}

/**
 * Append the vertical grid lines for the first x-axis (drawn full-height
 * across the plot). Ticks outside the visible range are skipped; `minor`
 * draws the log axis' minor ticks instead of the labelled ones. Returns the
 * advanced write index.
 * @param {Float32Array} buf
 * @param {number} p
 * @param {GridAxis} axis
 * @param {Padding} pad
 * @param {number} cw
 * @param {number} ch
 * @param {number} dpr
 * @returns {number}
 */
export function writeXGridLines(buf, p, axis, pad, cw, ch, dpr, minor = false) {
	if (!axis.showGrid || axis.max <= axis.min) return p;
	const ticks = minor ? (axis.minorTicks ?? []) : axis.ticks;
	const yTop = pad.top * dpr;
	const yBot = (pad.top + ch) * dpr;
	for (const t of ticks) {
		const norm = tickFraction(t, axis);
		if (norm < 0) continue;
		const sx = (pad.left + norm * cw) * dpr;
		buf[p++] = sx;
		buf[p++] = yTop;
		buf[p++] = sx;
		buf[p++] = yBot;
	}
	return p;
}

/**
 * Append the horizontal grid lines for every y-axis that opts in. Each
 * gridded axis adds a full-width line per visible tick (per minor tick with
 * `minor`). Returns the advanced write index.
 * @param {Float32Array} buf
 * @param {number} p
 * @param {readonly GridAxis[]} axes
 * @param {Padding} pad
 * @param {number} w
 * @param {number} ch
 * @param {number} dpr
 * @returns {number}
 */
export function writeYGridLines(buf, p, axes, pad, w, ch, dpr, minor = false) {
	const xL = pad.left * dpr;
	const xR = (w - pad.right) * dpr;
	for (const ax of axes) {
		if (!ax.showGrid || ax.max <= ax.min) continue;
		const ticks = minor ? (ax.minorTicks ?? []) : ax.ticks;
		for (const t of ticks) {
			const norm = tickFraction(t, ax);
			if (norm < 0) continue;
			const sy = (pad.top + (1 - norm) * ch) * dpr;
			buf[p++] = xL;
			buf[p++] = sy;
			buf[p++] = xR;
			buf[p++] = sy;
		}
	}
	return p;
}

/**
 * Append horizontal zero lines for every y-axis whose visible range straddles
 * 0 (skipping categorical axes and ones without grid). Each line extends from
 * the plot's left edge to a small arrow-tip stub on the right.
 * @param {Float32Array} buf
 * @param {number} p
 * @param {readonly ZeroLineAxis[]} axes
 * @param {Padding} pad
 * @param {number} w
 * @param {number} ch
 * @param {number} dpr
 * @returns {number}
 */
export function writeYZeroLines(buf, p, axes, pad, w, ch, dpr) {
	const xL = pad.left * dpr;
	const xTip = (w - pad.right + 8) * dpr;
	for (const ax of axes) {
		if (ax.categoryLabels) continue;
		if (!ax.showGrid) continue;
		if (!(ax.min <= 0 && ax.max >= 0 && ax.max > ax.min)) continue;
		const range = ax.max - ax.min;
		const norm = (0 - ax.min) / range;
		const sy = (pad.top + (1 - norm) * ch) * dpr;
		buf[p++] = xL;
		buf[p++] = sy;
		buf[p++] = xTip;
		buf[p++] = sy;
	}
	return p;
}

/**
 * Append the vertical zero line for the first x-axis when its visible range
 * straddles 0 and it is non-categorical with grid enabled. Drawn from the
 * plot's bottom up to a small arrow-tip stub above the plot.
 * @param {Float32Array} buf
 * @param {number} p
 * @param {ZeroLineAxis} axis
 * @param {Padding} pad
 * @param {number} cw
 * @param {number} h
 * @param {number} dpr
 * @returns {number}
 */
export function writeXZeroLine(buf, p, axis, pad, cw, h, dpr) {
	if (
		!axis.showGrid ||
		axis.categoryLabels ||
		!(axis.min <= 0 && axis.max >= 0 && axis.max > axis.min)
	)
		return p;
	const range = axis.max - axis.min;
	const norm = (0 - axis.min) / range;
	const sx = (pad.left + norm * cw) * dpr;
	const tipY = (pad.top - 8) * dpr;
	buf[p++] = sx;
	buf[p++] = (h - pad.bottom) * dpr;
	buf[p++] = sx;
	buf[p++] = tipY;
	return p;
}

/**
 * Append the plot's "U" frame border: left spine, top spine, and right
 * spine (the bottom is drawn by the x-axis line). 12 floats / 6 vertices.
 * @param {Float32Array} buf
 * @param {number} p
 * @param {Padding} pad
 * @param {number} w
 * @param {number} ch
 * @param {number} dpr
 * @returns {number}
 */
export function writeFramePlotBorder(buf, p, pad, w, ch, dpr) {
	const xL = pad.left * dpr;
	const xR = (w - pad.right) * dpr;
	const yT = pad.top * dpr;
	const yB = (pad.top + ch) * dpr;
	// Left spine
	buf[p++] = xL;
	buf[p++] = yT;
	buf[p++] = xL;
	buf[p++] = yB;
	// Top spine
	buf[p++] = xL;
	buf[p++] = yT;
	buf[p++] = xR;
	buf[p++] = yT;
	// Right spine
	buf[p++] = xR;
	buf[p++] = yT;
	buf[p++] = xR;
	buf[p++] = yB;
	return p;
}

/**
 * Append every x-axis horizontal line plus its tick marks, stacked below the
 * plot by each axis' cumulative offset. Returns the advanced write index.
 * @param {Float32Array} buf
 * @param {number} p
 * @param {readonly XAxisLine[]} axes
 * @param {readonly XAxisMetric[]} metrics
 * @param {Padding} pad
 * @param {number} w
 * @param {number} h
 * @param {number} cw
 * @param {number} dpr
 * @returns {number}
 */
export function writeXAxisLines(buf, p, axes, metrics, pad, w, h, cw, dpr) {
	for (let idx = 0; idx < axes.length; idx++) {
		const ax = axes[idx];
		const m = metrics[idx];
		if (!m) continue;
		const yL = (h - pad.bottom + m.cumulativeOffset) * dpr;
		// Axis spine: left edge to right tip
		buf[p++] = pad.left * dpr;
		buf[p++] = yL;
		buf[p++] = (w - pad.right + 8) * dpr;
		buf[p++] = yL;
		if (ax.max <= ax.min) continue;
		const tickEnd = yL + 6 * dpr;
		for (const t of ax.ticks) {
			const norm = tickFraction(t, ax);
			if (norm < 0) continue;
			const sx = (pad.left + norm * cw) * dpr;
			buf[p++] = sx;
			buf[p++] = yL;
			buf[p++] = sx;
			buf[p++] = tickEnd;
		}
		const minorEnd = yL + 6 * MINOR_TICK_RATIO * dpr;
		for (const t of ax.minorTicks ?? []) {
			const norm = tickFraction(t, ax);
			if (norm < 0) continue;
			const sx = (pad.left + norm * cw) * dpr;
			buf[p++] = sx;
			buf[p++] = yL;
			buf[p++] = sx;
			buf[p++] = minorEnd;
		}
	}
	return p;
}

/**
 * Append every y-axis vertical line plus its tick marks, placed left or right
 * of the plot per `position` and stacked outwards by `leftOffsets` /
 * `rightOffsets`. Returns the advanced write index.
 * @param {Float32Array} buf
 * @param {number} p
 * @param {readonly YAxisLine[]} axes
 * @param {Record<string, YAxisGutter | undefined>} axisLayout
 * @param {Record<string, number | undefined>} leftOffsets
 * @param {Record<string, number | undefined>} rightOffsets
 * @param {Padding} pad
 * @param {number} w
 * @param {number} h
 * @param {number} ch
 * @param {number} dpr
 * @returns {number}
 */
export function writeYAxisLines(
	buf,
	p,
	axes,
	axisLayout,
	leftOffsets,
	rightOffsets,
	pad,
	w,
	h,
	ch,
	dpr,
) {
	const tipY = (pad.top - 8) * dpr;
	const yBot = (h - pad.bottom) * dpr;
	for (const ax of axes) {
		const isLeft = ax.position === "left";
		const total = axisLayout[ax.id]?.total ?? DEFAULT_GUTTER_TOTAL;
		const xPos = isLeft
			? pad.left - (leftOffsets[ax.id] ?? 0) - total
			: w - pad.right + (rightOffsets[ax.id] ?? 0);
		const lineX = isLeft ? xPos + total : xPos;
		// Axis spine: bottom of plot up to arrow tip
		buf[p++] = lineX * dpr;
		buf[p++] = yBot;
		buf[p++] = lineX * dpr;
		buf[p++] = tipY;
		if (ax.max <= ax.min) continue;
		const xa = (isLeft ? lineX - 5 : lineX) * dpr;
		const xb = (isLeft ? lineX : lineX + 5) * dpr;
		for (const t of ax.ticks) {
			const norm = tickFraction(t, ax);
			if (norm < 0) continue;
			const sy = (pad.top + (1 - norm) * ch) * dpr;
			buf[p++] = xa;
			buf[p++] = sy;
			buf[p++] = xb;
			buf[p++] = sy;
		}
		const minorLen = 5 * MINOR_TICK_RATIO;
		const ma = (isLeft ? lineX - minorLen : lineX) * dpr;
		const mb = (isLeft ? lineX : lineX + minorLen) * dpr;
		for (const t of ax.minorTicks ?? []) {
			const norm = tickFraction(t, ax);
			if (norm < 0) continue;
			const sy = (pad.top + (1 - norm) * ch) * dpr;
			buf[p++] = ma;
			buf[p++] = sy;
			buf[p++] = mb;
			buf[p++] = sy;
		}
	}
	return p;
}

/**
 * Append zero-line arrow tips (TRIANGLES) for every straddling y-axis and
 * the first x-axis. Mirrors the predicate of writeYZeroLines/writeXZeroLine.
 * @param {Float32Array} buf
 * @param {number} p
 * @param {readonly ZeroLineAxis[]} yAxes
 * @param {ZeroLineAxis | undefined} xAxis
 * @param {Padding} pad
 * @param {number} w
 * @param {number} cw
 * @param {number} ch
 * @param {number} dpr
 * @returns {number}
 */
export function writeZeroLineArrows(buf, p, yAxes, xAxis, pad, w, cw, ch, dpr) {
	const aSize = ARROW_SIZE * dpr;
	for (const ax of yAxes) {
		if (ax.categoryLabels) continue;
		if (!ax.showGrid) continue;
		if (!(ax.min <= 0 && ax.max >= 0 && ax.max > ax.min)) continue;
		const range = ax.max - ax.min;
		const norm = (0 - ax.min) / range;
		const sy = (pad.top + (1 - norm) * ch) * dpr;
		const tipX = (w - pad.right + 8) * dpr;
		buf[p++] = tipX;
		buf[p++] = sy;
		buf[p++] = tipX - aSize;
		buf[p++] = sy - aSize / 2;
		buf[p++] = tipX - aSize;
		buf[p++] = sy + aSize / 2;
	}
	if (
		xAxis &&
		xAxis.showGrid &&
		!xAxis.categoryLabels &&
		xAxis.min <= 0 &&
		xAxis.max >= 0 &&
		xAxis.max > xAxis.min
	) {
		const range = xAxis.max - xAxis.min;
		const norm = (0 - xAxis.min) / range;
		const sx = (pad.left + norm * cw) * dpr;
		const tipY = (pad.top - 8) * dpr;
		buf[p++] = sx;
		buf[p++] = tipY;
		buf[p++] = sx - aSize / 2;
		buf[p++] = tipY + aSize;
		buf[p++] = sx + aSize / 2;
		buf[p++] = tipY + aSize;
	}
	return p;
}

/**
 * Append axis arrow tips (TRIANGLES) for every x-axis row and every y-axis.
 * No straddle/grid guards — these arrows belong to the axis frame itself.
 * @param {Float32Array} buf
 * @param {number} p
 * @param {readonly XAxisLine[]} xAxes
 * @param {readonly XAxisMetric[]} xAxesMetrics
 * @param {readonly YAxisLine[]} yAxes
 * @param {Record<string, YAxisGutter | undefined>} axisLayout
 * @param {Record<string, number | undefined>} leftOffsets
 * @param {Record<string, number | undefined>} rightOffsets
 * @param {Padding} pad
 * @param {number} w
 * @param {number} h
 * @param {number} dpr
 * @returns {number}
 */
export function writeAxisArrows(
	buf,
	p,
	xAxes,
	xAxesMetrics,
	yAxes,
	axisLayout,
	leftOffsets,
	rightOffsets,
	pad,
	w,
	h,
	dpr,
) {
	const aSize = ARROW_SIZE * dpr;
	for (let idx = 0; idx < xAxes.length; idx++) {
		const m = xAxesMetrics[idx];
		if (!m) continue;
		const yL = (h - pad.bottom + m.cumulativeOffset) * dpr;
		const tipX = (w - pad.right + 8) * dpr;
		buf[p++] = tipX;
		buf[p++] = yL;
		buf[p++] = (w - pad.right + 8 - 6) * dpr;
		buf[p++] = yL - aSize / 2;
		buf[p++] = (w - pad.right + 8 - 6) * dpr;
		buf[p++] = yL + aSize / 2;
	}
	const tipY = (pad.top - 8) * dpr;
	for (const ax of yAxes) {
		const isLeft = ax.position === "left";
		const total = axisLayout[ax.id]?.total ?? DEFAULT_GUTTER_TOTAL;
		const xPos = isLeft
			? pad.left - (leftOffsets[ax.id] ?? 0) - total
			: w - pad.right + (rightOffsets[ax.id] ?? 0);
		const lineX = isLeft ? xPos + total : xPos;
		buf[p++] = lineX * dpr;
		buf[p++] = tipY;
		buf[p++] = (lineX - 3) * dpr;
		buf[p++] = tipY + aSize;
		buf[p++] = (lineX + 3) * dpr;
		buf[p++] = tipY + aSize;
	}
	return p;
}

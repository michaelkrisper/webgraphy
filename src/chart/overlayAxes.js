// Copies axis-layout snapshots into a long-lived overlay-scratch buffer for
// the WebGL renderer, in place — entries are reused across frames to avoid
// allocations during pan/zoom — and updates an estimated vertex count used to
// size the renderer's GPU buffers. Separate so the
// transformation can be exercised independently.

/** @import { XAxisLayout, YAxisLayout } from "./chartTypes.js" */

/**
 * @typedef {object} OverlayXEntry
 * @property {string} id
 * @property {number} min
 * @property {number} max
 * @property {boolean} showGrid
 * @property {number[]} ticks
 * @property {number[]} [minorTicks] Log axes: unlabelled ticks (short marks, light grid).
 * @property {boolean} [log]
 * @property {string[]} [categoryLabels]
 */

/**
 * @typedef {object} OverlayYEntry
 * @property {string} id
 * @property {number} min
 * @property {number} max
 * @property {boolean} showGrid
 * @property {number[]} ticks
 * @property {number[]} [minorTicks]
 * @property {boolean} [log]
 * @property {"left" | "right"} position
 * @property {string[]} [categoryLabels]
 */

/**
 * @typedef {object} OverlayScratch
 * @property {OverlayXEntry[]} xAxes
 * @property {OverlayYEntry[]} yAxes
 * @property {number} [estVertexCount]
 */

// Baseline vertex budget covering chart-frame primitives that are always drawn
// (plot border, zero-axis line, padding triangles).
const BASE_VERTEX_COUNT = 12 + 12 + 32;

/**
 * @typedef {object} VertexCountAxis
 * @property {{ length: number }} ticks
 * @property {{ length: number }} [minorTicks]
 * @property {boolean} showGrid
 */

/**
 * Conservative upper bound on the vertices the overlay draw step will emit
 * for the given axis set: baseline frame + per-axis label/tick + optional
 * grid contributions (only the first x-axis carries vertical grid lines).
 * Used to grow the renderer's packed buffer ahead of time.
 * @param {readonly VertexCountAxis[]} xAxes
 * @param {readonly VertexCountAxis[]} yAxes
 * @returns {number}
 */
export function estimateOverlayVertexCount(xAxes, yAxes) {
	let est = BASE_VERTEX_COUNT;
	/** @param {VertexCountAxis} ax */
	const tickCount = (ax) => ax.ticks.length + (ax.minorTicks?.length ?? 0);
	if (xAxes[0]?.showGrid) est += tickCount(xAxes[0]) * 4;
	for (const ax of xAxes) est += (tickCount(ax) + 1) * 4 + 6;
	for (const ax of yAxes) {
		if (ax.showGrid) est += tickCount(ax) * 4;
		est += (tickCount(ax) + 1) * 4 + 6;
	}
	return est;
}

/**
 * @param {OverlayScratch} scratch
 * @param {XAxisLayout[]} xLayout
 * @param {YAxisLayout[]} yLayout
 * @returns {void}
 */
export function updateOverlayAxes(scratch, xLayout, yLayout) {
	const sx = scratch.xAxes;
	sx.length = xLayout.length;
	for (let i = 0; i < xLayout.length; i++) {
		const a = xLayout[i];
		let entry = sx[i];
		if (!entry) {
			entry = {
				id: a.id,
				min: a.min,
				max: a.max,
				showGrid: a.showGrid,
				ticks: [],
				minorTicks: a.ticks.minorTicks,
				log: a.scale === "log",
				categoryLabels: a.categoryLabels,
			};
			sx[i] = entry;
		} else {
			entry.id = a.id;
			entry.min = a.min;
			entry.max = a.max;
			entry.showGrid = a.showGrid;
			entry.minorTicks = a.ticks.minorTicks;
			entry.log = a.scale === "log";
			entry.categoryLabels = a.categoryLabels;
		}
		const src = a.ticks.result;
		const dst = entry.ticks;
		dst.length = src.length;
		for (let j = 0; j < src.length; j++) {
			const t = src[j];
			dst[j] = typeof t === "number" ? t : t.timestamp;
		}
	}
	const sy = scratch.yAxes;
	sy.length = yLayout.length;
	for (let i = 0; i < yLayout.length; i++) {
		const a = yLayout[i];
		let entry = sy[i];
		if (!entry) {
			entry = {
				id: a.id,
				min: a.min,
				max: a.max,
				showGrid: a.showGrid,
				ticks: a.ticks,
				minorTicks: a.minorTicks,
				log: a.scale === "log",
				position: a.position,
				categoryLabels: a.categoryLabels,
			};
			sy[i] = entry;
		} else {
			entry.id = a.id;
			entry.min = a.min;
			entry.max = a.max;
			entry.showGrid = a.showGrid;
			entry.ticks = a.ticks;
			entry.minorTicks = a.minorTicks;
			entry.log = a.scale === "log";
			entry.position = a.position;
			entry.categoryLabels = a.categoryLabels;
		}
	}

	scratch.estVertexCount = estimateOverlayVertexCount(sx, sy);
}

/**
 * @typedef {object} XAxisMetricsEntry
 * @property {string} id
 * @property {number} cumulativeOffset
 * @property {number} height
 */

/**
 * @typedef {object} OverlayContextScratch
 * @property {XAxisMetricsEntry[]} xAxesMetrics
 * @property {Record<string, { total: number; label: number }>} axisLayout
 * @property {Record<string, number>} leftOffsets
 * @property {Record<string, number>} rightOffsets
 * @property {string} axisColor
 * @property {string} zeroLineColor
 * @property {string} gridColor
 * @property {string} plotBg
 */

/**
 * @typedef {object} OverlayContext
 * @property {XAxisMetricsEntry[]} xAxesMetrics
 * @property {Record<string, { total: number; label: number }>} axisLayout
 * @property {Record<string, number>} leftOffsets
 * @property {Record<string, number>} rightOffsets
 * @property {string} axisColor
 * @property {string} zeroLineColor
 * @property {string} gridColor
 * @property {string} plotBg
 */

/**
 * Copy the per-frame "static" overlay context (axis metrics, gutter layout,
 * left/right offsets, theme colours) onto the long-lived scratch buffer that
 * the WebGL renderer reads each frame. Mutates the scratch in place.
 * @param {OverlayContextScratch} scratch
 * @param {OverlayContext} ctx
 * @returns {void}
 */
export function applyOverlayContext(scratch, ctx) {
	scratch.xAxesMetrics = ctx.xAxesMetrics;
	scratch.axisLayout = ctx.axisLayout;
	scratch.leftOffsets = ctx.leftOffsets;
	scratch.rightOffsets = ctx.rightOffsets;
	scratch.axisColor = ctx.axisColor;
	scratch.zeroLineColor = ctx.zeroLineColor;
	scratch.gridColor = ctx.gridColor;
	scratch.plotBg = ctx.plotBg;
}

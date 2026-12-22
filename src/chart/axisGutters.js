// Pure geometry for the Y-axis "gutters" — the stacked label/tick strips on
// the left and right of the plot. Separate so the
// offset/width math can be unit-tested in isolation.

import {
	calcLogTicks,
	calcNumericPrecision,
	calcNumericStep,
	formatAxisLabel,
	Y_TICK_SPACING_PX,
} from "../utils/axisCalculations.js";
/** @import { AxisScale } from "../utils/axisScale.js" */

export const DEFAULT_GUTTER_TOTAL = 40;

/**
 * @typedef {object} GutterLayout
 * @property {number} total
 */

/**
 * Pixel width reserved for an axis gutter, falling back to a default.
 * @param {Record<string, GutterLayout>} axisLayout
 * @param {string} id
 * @returns {number}
 */
export function gutterTotal(axisLayout, id) {
	return axisLayout[id]?.total || DEFAULT_GUTTER_TOTAL;
}

/**
 * Cumulative pixel offset of each gutter from the plot edge, in order.
 * The first axis sits flush against the plot (offset 0) and each subsequent
 * axis is pushed outward by the preceding gutters' widths.
 * @param {readonly { id: string }[]} axes
 * @param {Record<string, GutterLayout>} axisLayout
 * @returns {Record<string, number>}
 */
export function computeAxisOffsets(axes, axisLayout) {
	/** @type {Record<string, number>} */
	const offsets = {};
	let off = 0;
	for (const a of axes) {
		offsets[a.id] = off;
		off += gutterTotal(axisLayout, a.id);
	}
	return offsets;
}

/**
 * Combined pixel width of a set of axis gutters.
 * @param {readonly { id: string }[]} axes
 * @param {Record<string, GutterLayout>} axisLayout
 * @returns {number}
 */
export function sumGutterTotals(axes, axisLayout) {
	let sum = 0;
	for (const a of axes) sum += gutterTotal(axisLayout, a.id);
	return sum;
}

/**
 * Size a single Y-axis gutter based on the widest label it will need to
 * render. For categorical axes the widest category label drives the width;
 * for numeric axes the precision implied by the range and chart height does.
 * Returns the inner label width and the total gutter width (label + tick
 * area). The label width is capped at 100px.
 * @param {{ min: number; max: number; scale?: AxisScale }} axis
 * @param {number} height
 * @param {readonly string[] | undefined} categoryLabels
 * @returns {{ label: number; total: number }}
 */
export function measureYAxisGutter(axis, height, categoryLabels) {
	/** @type {number} */
	let widestValChars;
	if (categoryLabels) {
		widestValChars = categoryLabels.reduce(
			(acc, n) => Math.max(acc, n?.length ?? 0),
			1,
		);
	} else if (axis.scale === "log") {
		const { ticks, precision } = calcLogTicks(
			axis.min,
			axis.max,
			height,
			Y_TICK_SPACING_PX,
		);
		widestValChars = 1;
		for (const t of ticks) {
			if (t < axis.min || t > axis.max) continue;
			const len = formatAxisLabel(t, precision).length;
			if (len > widestValChars) widestValChars = len;
		}
	} else {
		const step = calcNumericStep(
			axis.max - axis.min,
			Math.max(2, Math.floor(height / 30)),
		);
		const precision = calcNumericPrecision(step);
		widestValChars = Math.max(
			formatAxisLabel(axis.min, precision).length,
			formatAxisLabel(axis.max, precision).length,
		);
	}
	const labelWidth = Math.min(100, widestValChars * 6);
	return { label: labelWidth, total: labelWidth + 24 };
}

// What pan, zoom and easing do to one axis range. Everything happens in scale
// space (log10 on a log axis), so a gesture feels the same on every axis.

import { fromScale, mapRangeInScale, toScale } from "../utils/axisScale.js";

/** @import { AxisScale } from "../utils/axisScale.js" */
/** @typedef {{ min: number, max: number }} Range */
/** @typedef {Range & { id: string, scale?: AxisScale }} Axis */

/**
 * The part of the range between two positions along the axis (0 is its start,
 * 1 its end); positions outside widen it.
 * @param {Range} range
 * @param {number} from
 * @param {number} to
 * @param {boolean} log
 */
export const cropRange = ({ min, max }, from, to, log) =>
	mapRangeInScale(min, max, log, (lo, hi) => ({
		min: lo + (hi - lo) * from,
		max: lo + (hi - lo) * to,
	}));

/**
 * Moves the range along by a fraction of its length.
 * @param {Range} range
 * @param {number} by
 * @param {boolean} log
 */
export const panRange = (range, by, log) => cropRange(range, by, 1 + by, log);

/**
 * Zooms by a factor (above 1 is out), keeping the value at `position` in place.
 * @param {Range} range
 * @param {number} position along the axis, 0 to 1
 * @param {number} factor
 * @param {boolean} log
 */
export const zoomRange = (range, position, factor, log) =>
	cropRange(
		range,
		position - position * factor,
		position + (1 - position) * factor,
		log,
	);

/** Below this share of the axis (a quarter pixel) an approach has arrived. */
const ARRIVED = 2e-4;

/**
 * One step from a range towards another. Returns the target itself once the
 * rest of the way is too short to see.
 * @param {Range} from
 * @param {Range} to
 * @param {number} share of the way to go, 1 is all of it
 * @param {boolean} log
 * @returns {Range}
 */
export function approach(from, to, share, log) {
	if (share >= 1) return to;
	const end = { min: toScale(to.min, log), max: toScale(to.max, log) };
	/** @param {"min" | "max"} edge */
	const step = (edge) => {
		const start = toScale(from[edge], log);
		return start + (end[edge] - start) * share;
	};
	const min = step("min");
	const max = step("max");
	const near = Math.abs(end.max - end.min) * ARRIVED;
	return Math.abs(end.min - min) <= near && Math.abs(end.max - max) <= near
		? to
		: { min: fromScale(min, log), max: fromScale(max, log) };
}

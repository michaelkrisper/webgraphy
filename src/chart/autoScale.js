// Which range an axis needs to show its data.

import { mapRangeInScale } from "../utils/axisScale.js";
import { findFirstGE, findLastLE } from "../utils/binarySearch.js";
import { getColumnIndex } from "../utils/columns.js";
import { AXIS_PADDING_RATIO, columnBounds, unite } from "./newSeriesFit.js";
import { getOrComputeMonotonicity } from "./seriesPrep.js";

/** @import { Dataset, SeriesConfig } from "../services/persistence.js" */
/** @import { Axis, Range } from "./ranges.js" */

// Columns never change, so whether one is sorted is found out once.
/** @type {WeakMap<Float32Array, boolean>} */
const sortedColumns = new WeakMap();

/**
 * Y bounds of the points whose x lies within [xMin, xMax]; null if there are
 * none. With `positiveOnly` (log y axes) values <= 0 are ignored.
 * @param {Float32Array} xData
 * @param {number} refX
 * @param {Float32Array} yData
 * @param {number} refY
 * @param {number} xMin
 * @param {number} xMax
 * @returns {Range | null}
 */
export function visibleYBounds(
	xData,
	refX,
	yData,
	refY,
	xMin,
	xMax,
	positiveOnly = false,
) {
	let first = 0;
	let last = Math.min(xData.length, yData.length) - 1;
	// Scatter data, or x with gaps, has to be looked through completely.
	if (getOrComputeMonotonicity(xData, sortedColumns)) {
		first = findFirstGE(xData, xMin, refX, -1);
		last = findLastLE(xData, xMax, refX, -1);
		if (first === -1 || last === -1) return null;
	}
	let min = Infinity;
	let max = -Infinity;
	for (let i = first; i <= last; i++) {
		const x = xData[i] + refX;
		const y = yData[i] + refY;
		if (!(x >= xMin && x <= xMax) || (positiveOnly && !(y > 0))) continue;
		if (y < min) min = y;
		if (y > max) max = y;
	}
	return min === Infinity ? null : { min, max };
}

/** @param {(Range | null | undefined)[]} bounds */
const union = (bounds) =>
	bounds.reduce(
		(/** @type {Range | undefined} */ all, one) => (one ? unite(all, one) : all),
		undefined,
	);

/**
 * What the datasets put on an x axis.
 * @param {Axis} axis
 * @param {readonly Dataset[]} datasets those on the axis
 */
export const xExtent = (axis, datasets) =>
	union(
		datasets.map((ds) => columnBounds(ds, ds.xAxisColumn, axis.scale === "log")),
	);

/**
 * What the series put on a y axis, or only what of it is visible if the
 * ranges of the x axes are given.
 * @param {Axis} axis
 * @param {readonly SeriesConfig[]} series those on the axis
 * @param {ReadonlyMap<string, Dataset>} datasetsById
 * @param {Readonly<Record<string, Range>>} [xRanges] by axis id
 */
export function yExtent(axis, series, datasetsById, xRanges) {
	const log = axis.scale === "log";
	return union(
		series.map((s) => {
			const ds = datasetsById.get(s.sourceId);
			if (!ds) return null;
			if (!xRanges) return columnBounds(ds, s.yColumn, log);
			const x = ds.data[getColumnIndex(ds, ds.xAxisColumn)];
			const y = ds.data[getColumnIndex(ds, s.yColumn)];
			const range = xRanges[ds.xAxisId];
			if (!x || !y || !range) return null;
			return visibleYBounds(
				x.data,
				x.refPoint,
				y.data,
				y.refPoint,
				range.min,
				range.max,
				log,
			);
		}),
	);
}

/**
 * The range that shows `extent` with some room around it in one of `count`
 * equal slices of the axis, counted from its upper end.
 * @param {Range} extent
 * @param {boolean} log
 * @param {number} [slice]
 * @param {number} [count]
 */
export const fitRange = ({ min, max }, log, slice = 0, count = 1) =>
	mapRangeInScale(min, max, log, (lo, hi) => {
		const pad = (hi - lo || 1) * AXIS_PADDING_RATIO;
		const height = hi - lo + 2 * pad;
		const bottom = lo - pad - height * (count - 1 - slice);
		return { min: bottom, max: bottom + height * count };
	});

// Pure X-axis row geometry. Each visible
// x-axis occupies a horizontal strip below the plot — date axes are taller
// to fit the secondary-label row, others are shorter. `computeXAxesMetrics`
// stacks these strips and records each axis' cumulative pixel offset from
// the plot's bottom edge.

/** @import { XAxisMetrics } from "./chartTypes.js" */

/** @typedef {"date" | "numeric" | "categorical"} XMode */

/**
 * Heights and label baselines for a single x-axis strip, by mode.
 * @param {XMode} xMode
 * @returns {Omit<XAxisMetrics, "id" | "cumulativeOffset">}
 */
export function getXAxisRowMetrics(xMode) {
	if (xMode === "date") {
		return {
			height: 70,
			labelBottom: 22,
			secLabelBottom: 40,
			titleBottom: 60,
		};
	}
	return { height: 50, labelBottom: 26, secLabelBottom: 0, titleBottom: 40 };
}

/**
 * Stack each axis' strip below the plot and tag it with its cumulative
 * offset (the sum of preceding strips' heights).
 * @param {readonly { id: string; xMode: XMode }[]} axes
 * @returns {XAxisMetrics[]}
 */
export function computeXAxesMetrics(axes) {
	/** @type {XAxisMetrics[]} */
	const result = [];
	let currentOffset = 0;
	for (const axis of axes) {
		const base = getXAxisRowMetrics(axis.xMode);
		result.push({ ...base, id: axis.id, cumulativeOffset: currentOffset });
		currentOffset += base.height;
	}
	return result;
}

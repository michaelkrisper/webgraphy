/** @import { DataColumn } from "../persistence.js" */

/**
 * @typedef {object} ColumnStats
 * @property {number} rows Rows considered: all, or those whose x lies in the range.
 * @property {number} n Finite values among them.
 * @property {number} min
 * @property {number} max
 * @property {number} mean
 * @property {number | null} std Sample standard deviation (n - 1); null below two values.
 */

/** @typedef {Pick<DataColumn, "data" | "refPoint">} Column */

/**
 * Summary statistics of `y`, optionally over the rows whose `x` lies within
 * [xMin, xMax]. The accumulation runs on the stored offsets and adds
 * `refPoint` once at the end, so date columns keep their precision. x is not
 * assumed sorted (scatter data), so this is a linear scan.
 * @param {Column} y
 * @param {Column} [x]
 * @param {{ min: number; max: number }} [range]
 * @returns {ColumnStats}
 */
export function columnStatistics(y, x, range) {
	const filter = x && range ? { x, ...range } : null;
	const len = filter
		? Math.min(filter.x.data.length, y.data.length)
		: y.data.length;
	let rows = 0;
	let n = 0;
	let mean = 0;
	let m2 = 0;
	let min = Infinity;
	let max = -Infinity;
	for (let i = 0; i < len; i++) {
		if (filter) {
			const xv = filter.x.data[i] + filter.x.refPoint;
			if (!(xv >= filter.min && xv <= filter.max)) continue;
		}
		rows++;
		const v = y.data[i];
		if (!Number.isFinite(v)) continue;
		// Welford: stable where a sum of squares would cancel.
		n++;
		const delta = v - mean;
		mean += delta / n;
		m2 += delta * (v - mean);
		if (v < min) min = v;
		if (v > max) max = v;
	}
	const ref = y.refPoint;
	return {
		rows,
		n,
		min: n ? min + ref : Number.NaN,
		max: n ? max + ref : Number.NaN,
		mean: n ? mean + ref : Number.NaN,
		std: n > 1 ? Math.sqrt(m2 / (n - 1)) : null,
	};
}

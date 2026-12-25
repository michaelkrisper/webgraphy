/**
 * @import {
 *   DataColumn,
 *   Dataset,
 *   XAxisConfig,
 * } from "../services/persistence.js"
 */

/**
 * Resolve a column name to its index in `ds.columns`. Prefers an exact match,
 * then falls back to a `"<prefix>: <columnName>"` suffix match. Returns -1 if
 * absent. Column counts are small (tens at most), so a direct scan is fine.
 * @param {Pick<Dataset, "columns">} ds
 * @param {string} columnName
 * @returns {number}
 */
export function getColumnIndex(ds, columnName) {
	const idx = ds.columns.indexOf(columnName);
	if (idx !== -1) return idx;
	return ds.columns.findIndex((c) => c.endsWith(`: ${columnName}`));
}

/** @param {string} name */
export const isTimeColumn = (name) => /time|date/i.test(name);

/** @param {string[]} columns */
export const timeColumnIndex = (columns) => columns.findIndex(isTimeColumn);

/**
 * A column without any number has the bounds {Infinity, -Infinity}. No axis can
 * show that, and it does not survive saving.
 * @param {{ min: number, max: number }} [range]
 * @returns {range is { min: number, max: number }}
 */
export const isFiniteRange = (range) =>
	!!range &&
	Number.isFinite(range.min) &&
	Number.isFinite(range.max) &&
	range.min <= range.max;

/**
 * How an x axis shows this column: categories, dates, or plain numbers.
 * @param {DataColumn} [col]
 * @returns {XAxisConfig["xMode"]}
 */
export const xModeFor = (col) =>
	col?.categoryLabels ? "categorical" : col?.isFloat64 ? "date" : "numeric";

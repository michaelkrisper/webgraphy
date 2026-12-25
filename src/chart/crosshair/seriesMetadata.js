/**
 * @import {
 *   Dataset,
 *   SeriesConfig,
 *   XAxisConfig,
 *   YAxisConfig,
 * } from "../../services/persistence.js"
 */
import { DEFAULT_X_AXIS_ID, getAxisById } from "../../utils/axisId.js";
import { getColumnIndex } from "../../utils/columns.js";

/**
 * @typedef {object} SeriesMetadata
 * @property {SeriesConfig} series
 * @property {Dataset} ds
 * @property {YAxisConfig} axis
 * @property {XAxisConfig} xAxis
 * @property {number} xIdx
 * @property {number} yIdx
 * @property {{ data: Float32Array; refPoint: number; categoryLabels?: string[] }} xCol
 * @property {{ data: Float32Array; refPoint: number; categoryLabels?: string[] }} yCol
 */

/**
 * Visible series resolved to their dataset, axes and x/y columns.
 * @param {readonly SeriesConfig[]} series
 * @param {readonly Dataset[]} datasets
 * @param {readonly XAxisConfig[]} xAxes
 * @param {readonly YAxisConfig[]} yAxes
 * @returns {SeriesMetadata[]}
 */
export function buildSeriesMetadata(series, datasets, xAxes, yAxes) {
	const datasetsById = new Map(datasets.map((d) => [d.id, d]));
	/** @type {SeriesMetadata[]} */
	const out = [];
	for (const s of series) {
		if (s.hidden) continue;
		const ds = datasetsById.get(s.sourceId);
		const axis = getAxisById(/** @type {YAxisConfig[]} */ (yAxes), s.yAxisId);
		const xAxis = getAxisById(
			/** @type {XAxisConfig[]} */ (xAxes),
			ds?.xAxisId || DEFAULT_X_AXIS_ID,
		);
		if (!ds || !axis || !xAxis) continue;
		const xIdx = getColumnIndex(ds, ds.xAxisColumn);
		const yIdx = getColumnIndex(ds, s.yColumn);
		if (xIdx === -1 || yIdx === -1) continue;
		const xCol = ds.data[xIdx];
		const yCol = ds.data[yIdx];
		if (!xCol?.data || !yCol?.data) continue;
		out.push({ series: s, ds, axis, xAxis, xIdx, yIdx, xCol, yCol });
	}
	return out;
}

/**
 * Tooltip name per x axis: its datasets' x column names joined by " / ".
 * @param {readonly Dataset[]} datasets
 * @returns {Record<string, string>}
 */
export function buildXAxisNames(datasets) {
	/** @type {Record<string, string[]>} */
	const columnsByX = {};
	for (const d of datasets) {
		const xId = d.xAxisId || DEFAULT_X_AXIS_ID;
		const cols = columnsByX[xId] ?? [];
		cols.push(d.xAxisColumn);
		columnsByX[xId] = cols;
	}
	/** @type {Record<string, string>} */
	const out = {};
	for (const xId in columnsByX) {
		const cols = columnsByX[xId];
		out[xId] = cols.length > 1 ? [...new Set(cols)].join(" / ") : cols[0];
	}
	return out;
}

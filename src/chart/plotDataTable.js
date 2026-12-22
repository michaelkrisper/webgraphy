/**
 * @import {
 *   DataColumn,
 *   Dataset,
 *   SeriesConfig,
 *   XAxisConfig,
 * } from "../services/persistence.js"
 */
import { getAxisById } from "../utils/axisCalculations.js";
import { isLogAxis } from "../utils/axisScale.js";
import { getColumnIndex } from "../utils/columns.js";
import { escapeTextCell, makeCellFormatter } from "../utils/csv-export.js";
import { m4ByLogXFloat32, m4ByXFloat32 } from "../utils/decimation.js";
import { formatReading } from "../utils/displayFormat.js";
import { formatFullDate } from "../utils/time.js";

/**
 * The plotted data as a table.
 *
 * `role="img"` plus a generated name (#720) tells a screen reader that there
 * is a chart and over which ranges; it says nothing about what the data does.
 * This turns the same points the renderer draws into rows.
 *
 * Two choices are baked in, both for the reason the issue gives:
 *
 * - **Viewport, not whole dataset.** The rows cover the announced axis range,
 *   which is what the chart is showing and is orders of magnitude smaller
 *   than a column that routinely holds a million points.
 * - **The renderer's own decimation.** `m4ByXFloat32` (`m4ByLogXFloat32` on
 *   a log x axis, buckets uniform in log10(x)) is the function the renderer's
 *   decimation cache calls, so the rows are the extrema the line is actually
 *   drawn through rather than a second sampling path that can drift away
 *   from the picture.
 */

/**
 * Rows emitted per series, whatever the dataset size. M4 emits at most four
 * points per bucket plus one continuity anchor at each edge, so the bucket
 * count is chosen to stay under the cap; anything left over is trimmed and
 * reported through `truncated`.
 */
export const MAX_TABLE_ROWS = 200;

const BUCKETS = Math.floor((MAX_TABLE_ROWS - 2) / 4);

/**
 * @typedef {object} PlotTableRow
 * @property {number} x World values, i.e. the column values with their `refPoint` added back.
 * @property {number} y
 */

/**
 * @typedef {object} PlotTableSeries
 * @property {string} id
 * @property {string} name
 * @property {string} xAxisName
 * @property {XAxisConfig["xMode"]} xMode
 * @property {PlotTableRow[]} rows
 * @property {boolean} truncated True when the row cap trimmed the decimated output.
 * @property {DataColumn} xColumn Source columns, for exporting the rows with the CSV cell formatting.
 * @property {DataColumn} yColumn
 */

/**
 * @typedef {object} PlotDataTableInput
 * @property {readonly SeriesConfig[]} series
 * @property {readonly Dataset[]} datasets
 * @property {readonly XAxisConfig[]} xAxes
 */

/**
 * One table per visible series; series with no resolvable column are skipped.
 * @param {PlotDataTableInput} options
 * @returns {PlotTableSeries[]}
 */
export function buildPlotDataTable({ series, datasets, xAxes }) {
	const dsById = new Map(datasets.map((d) => [d.id, d]));
	/** @type {PlotTableSeries[]} */
	const tables = [];

	for (const s of series) {
		if (s.hidden) continue;
		const ds = dsById.get(s.sourceId);
		if (!ds) continue;
		const xAxis = getAxisById(/** @type {XAxisConfig[]} */ (xAxes), ds.xAxisId);
		if (!xAxis) continue;

		const xIdx = getColumnIndex(ds, ds.xAxisColumn);
		const yIdx = getColumnIndex(ds, s.yColumn);
		if (xIdx === -1 || yIdx === -1) continue;
		const xCol = ds.data[xIdx];
		const yCol = ds.data[yIdx];
		if (!xCol?.data || !yCol?.data) continue;

		// Bucket width in scale space: decades on a log axis.
		const log = isLogAxis(xAxis);
		const span = log
			? Math.log10(xAxis.max) - Math.log10(xAxis.min)
			: xAxis.max - xAxis.min;
		if (!Number.isFinite(span) || span <= 0) continue;

		const { x, y } = (log ? m4ByLogXFloat32 : m4ByXFloat32)(
			xCol.data,
			yCol.data,
			xCol.refPoint,
			xAxis.min,
			xAxis.max,
			span / BUCKETS,
		);

		/** @type {PlotTableRow[]} */
		const rows = [];
		for (let i = 0; i < x.length && rows.length < MAX_TABLE_ROWS; i++) {
			rows.push({ x: x[i] + xCol.refPoint, y: y[i] + yCol.refPoint });
		}

		tables.push({
			id: s.id,
			name: s.name || s.yColumn,
			xAxisName: xAxis.name || ds.xAxisColumn,
			xMode: xAxis.xMode,
			rows,
			truncated: x.length > rows.length,
			xColumn: xCol,
			yColumn: yCol,
		});
	}

	return tables;
}

/**
 * Same formatting the crosshair uses, so a cell reads like its tooltip.
 * @param {number} value
 * @param {XAxisConfig["xMode"]} [xMode]
 * @returns {string}
 */
export function formatTableValue(value, xMode) {
	if (!Number.isFinite(value)) return "—";
	if (xMode === "date") return formatFullDate(value);
	return formatReading(value);
}

/**
 * The shown rows as tab-separated text for the clipboard: one block per
 * series, separated by a blank line. Cells use the CSV export's formatting
 * (ISO dates, round-trip numbers, empty gaps) rather than the localised
 * display strings, so the paste lands in a spreadsheet as numbers.
 * @param {readonly PlotTableSeries[]} tables
 * @returns {string}
 */
export function plotTableToTsv(tables) {
	return tables
		.map((t) => {
			const fx = makeCellFormatter(t.xColumn, "\t");
			const fy = makeCellFormatter(t.yColumn, "\t");
			const xRef = t.xColumn.refPoint;
			const yRef = t.yColumn.refPoint;
			let out = `${escapeTextCell(t.xAxisName, "\t")}\t${escapeTextCell(t.name, "\t")}\n`;
			for (const r of t.rows) {
				out += `${fx(Math.fround(r.x - xRef))}\t${fy(Math.fround(r.y - yRef))}\n`;
			}
			return out;
		})
		.join("\n");
}

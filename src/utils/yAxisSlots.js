/** @import { SeriesConfig, YAxisConfig } from "../services/persistence.js" */
import { yAxisTitleText } from "./yAxisTitle.js";

const Y_AXIS_SLOTS = 9;

/**
 * @typedef {Pick<SeriesConfig, "yAxisId" | "name" | "yColumn"> & { lineColor?: string }} AxisSeries
 */

/**
 * @typedef {object} UsedYAxis
 * @property {number} slot Slot number, 1-9.
 * @property {string} id
 * @property {string} title Same text the chart draws as the axis title.
 * @property {string[]} colors Distinct line colours of the series on the axis, in series order.
 */

/**
 * @param {string} id
 * @returns {number}
 */
export const yAxisSlot = (id) => Number.parseInt(id.split("-")[1], 10) || 1;

/**
 * The y axes that carry at least one series, by slot number.
 * @param {readonly AxisSeries[]} series
 * @param {readonly Pick<YAxisConfig, "id" | "title">[]} [yAxes]
 * @returns {UsedYAxis[]}
 */
export function usedYAxes(series, yAxes = []) {
	/** @type {Map<string, { series: AxisSeries[]; colors: string[] }>} */
	const byId = new Map();
	for (const s of series) {
		let entry = byId.get(s.yAxisId);
		if (!entry) {
			entry = { series: [], colors: [] };
			byId.set(s.yAxisId, entry);
		}
		entry.series.push(s);
		if (s.lineColor && !entry.colors.includes(s.lineColor)) {
			entry.colors.push(s.lineColor);
		}
	}
	return Array.from(byId, ([id, { series: onAxis, colors }]) => ({
		slot: yAxisSlot(id),
		id,
		title: yAxisTitleText(yAxes.find((a) => a.id === id)?.title, onAxis),
		colors,
	})).sort((a, b) => a.slot - b.slot);
}

/**
 * Lowest slot no series uses, or null when all nine are taken.
 * @param {readonly Pick<SeriesConfig, "yAxisId">[]} series
 * @returns {number | null}
 */
export function firstFreeYAxisSlot(series) {
	for (let n = 1; n <= Y_AXIS_SLOTS; n++) {
		if (!series.some((s) => s.yAxisId === `axis-${n}`)) return n;
	}
	return null;
}

/**
 * Axis-level settings (side, grid) are shown once per axis, on the first row
 * that uses it, so rows sharing an axis do not look independently settable.
 * @param {readonly Pick<SeriesConfig, "id" | "yAxisId">[]} series
 * @param {Pick<SeriesConfig, "id" | "yAxisId">} row
 * @returns {boolean}
 */
export function ownsYAxisRow(series, row) {
	const first = series.find((s) => s.yAxisId === row.yAxisId);
	return !first || first.id === row.id;
}

/** @import { SeriesConfig } from "../services/persistence.js" */

/**
 * @typedef {Pick<SeriesConfig, "name" | "yColumn"> & { lineColor?: string }} TitleSeries
 */

/**
 * @typedef {object} TitlePart
 * @property {string} text
 * @property {string} color
 */

export const Y_TITLE_SEPARATOR = " / ";

/**
 * The automatic y-axis title: the names of its series, joined.
 * @param {readonly TitleSeries[]} series
 * @returns {string}
 */
export const autoYAxisTitle = (series) =>
	series.map((s) => s.name || s.yColumn).join(Y_TITLE_SEPARATOR);

/**
 * The title a y axis shows: its custom `title`, else the automatic one.
 * @param {string | undefined} title
 * @param {readonly TitleSeries[]} series
 * @returns {string}
 */
export const yAxisTitleText = (title, series) =>
	title || autoYAxisTitle(series);

/**
 * The y-axis title as coloured parts, separators not included. A custom
 * title is one part, in the series colour when all its series share one
 * (like an x-axis title); the automatic title is each series' name in its
 * own colour.
 * @param {string | undefined} title
 * @param {readonly TitleSeries[]} series
 * @param {string} labelColor
 * @returns {TitlePart[]}
 */
export function yAxisTitleParts(title, series, labelColor) {
	if (title) {
		const colors = new Set(series.map((s) => s.lineColor));
		const only = colors.size === 1 ? series[0]?.lineColor : undefined;
		return [{ text: title, color: only ?? labelColor }];
	}
	return series.map((s) => ({
		text: s.name || s.yColumn,
		color: s.lineColor ?? labelColor,
	}));
}

/**
 * The `title` to store for what was typed: blank, or the automatic title
 * itself, means automatic, so an unchanged rename does not freeze the title
 * against later series changes.
 * @param {string} typed
 * @param {readonly TitleSeries[]} series
 * @returns {string | undefined}
 */
export function customYAxisTitle(typed, series) {
	const t = typed.trim();
	return t && t !== autoYAxisTitle(series) ? t : undefined;
}

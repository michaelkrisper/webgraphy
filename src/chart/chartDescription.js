/**
 * @import {
 *   Dataset,
 *   SeriesConfig,
 *   XAxisConfig,
 *   YAxisConfig,
 * } from "../services/persistence.js"
 */
import { formatReading } from "../utils/displayFormat.js";
import {
	formatShortcutKeys,
	SHORTCUTS,
	shortcutHint,
} from "../utils/shortcuts.js";
import { formatFullDate } from "../utils/time.js";

/**
 * The plot is a WebGL canvas, which is entirely opaque to assistive
 * technology: without an accessible name it is announced as nothing at all.
 * This builds that name from the same data the renderer draws, so it stays in
 * step with what is on screen instead of being a fixed string.
 *
 * Kept short on purpose. A screen reader announces the whole label in one go,
 * so it names what is plotted and over which ranges; per-point data belongs in
 * a table, not in a label.
 * @param {"panX" | "panY"} id
 */

const keys = (id) => formatShortcutKeys(SHORTCUTS[id]).join("/");

/**
 * `aria-description` of the plot canvas: the label says what is plotted, this
 * says how to move around in it once it has focus.
 */
export const CHART_KEYS_DESCRIPTION = `${keys("panX")} and ${keys("panY")} pan, ${shortcutHint(SHORTCUTS.zoomIn)}/${shortcutHint(SHORTCUTS.zoomOut)} zoom, ${shortcutHint(SHORTCUTS.fitAll)} fits all axes, ${shortcutHint(SHORTCUTS.showShortcuts)} lists every shortcut. Click to pin measurement cursors`;

/** Series listed by name before the label switches to a count. */
const MAX_NAMED_SERIES = 5;

/**
 * @param {number} value
 * @param {XAxisConfig["xMode"]} xMode
 * @returns {string}
 */
function formatBound(value, xMode) {
	if (!Number.isFinite(value)) return "unknown";
	if (xMode === "date") return formatFullDate(value);
	// Six significant digits keep long floats from flooding the announcement.
	return formatReading(value, 6);
}

/**
 * @typedef {object} DescribeChartInput
 * @property {readonly SeriesConfig[]} series
 * @property {readonly Dataset[]} datasets
 * @property {readonly XAxisConfig[]} xAxes
 * @property {readonly YAxisConfig[]} yAxes
 */

/**
 * A one-sentence-per-part description of the current chart, suitable for
 * `aria-label` on the plot canvas.
 * @param {DescribeChartInput} options
 * @returns {string}
 */
export function describeChart({ series, datasets, xAxes, yAxes }) {
	const visible = series.filter((s) => !s.hidden);
	if (visible.length === 0) {
		return "Empty chart. No data series are displayed.";
	}

	const names = visible.map((s) => s.name || s.yColumn);
	const seriesPart =
		names.length <= MAX_NAMED_SERIES
			? `${names.length} data series: ${names.join(", ")}.`
			: `${names.length} data series, including ${names
					.slice(0, MAX_NAMED_SERIES)
					.join(", ")}.`;

	// Only axes actually carrying a visible series are announced; the other
	// slots exist up front but are empty. A series reaches its x axis through
	// its dataset, which is what owns the x column.
	const xAxisIdByDatasetId = new Map(datasets.map((d) => [d.id, d.xAxisId]));
	/** @type {Set<string>} */
	const usedXIds = new Set();
	for (const s of visible) {
		const xAxisId = xAxisIdByDatasetId.get(s.sourceId);
		if (xAxisId) usedXIds.add(xAxisId);
	}
	const usedYIds = new Set(visible.map((s) => s.yAxisId));

	/** @type {string[]} */
	const axisParts = [];
	for (const axis of xAxes) {
		if (!usedXIds.has(axis.id)) continue;
		const label = axis.name || "Horizontal axis";
		axisParts.push(
			`${label} from ${formatBound(axis.min, axis.xMode)} to ${formatBound(
				axis.max,
				axis.xMode,
			)}.`,
		);
	}
	for (const axis of yAxes) {
		if (!usedYIds.has(axis.id)) continue;
		const label = axis.name || "Vertical axis";
		axisParts.push(
			`${label} from ${formatBound(axis.min, "numeric")} to ${formatBound(
				axis.max,
				"numeric",
			)}.`,
		);
	}

	return `Line chart. ${seriesPart} ${axisParts.join(" ")}`.trim();
}

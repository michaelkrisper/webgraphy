// Where everything on the plot goes, worked out from the axes in use.

import {
	calcLogTicks,
	calcNumericPrecision,
	calcNumericStep,
	formatAxisLabel,
	Y_TICK_SPACING_PX,
} from "../utils/axisCalculations.js";
import {
	Y_TITLE_SEPARATOR,
	yAxisTitleParts,
	yAxisTitleText,
} from "../utils/yAxisTitle.js";
import {
	computeXAxisCategoryLabels,
	computeYAxisCategoryLabels,
} from "./categoryLabels.js";

/** @import { Dataset, SeriesConfig, XAxisConfig, YAxisConfig } from "../services/persistence.js" */
/** @import { Theme } from "../themes.js" */
/** @import { SceneContext } from "./scene.js" */

/** @typedef {ReturnType<typeof chartLayout>} ChartLayout */

/**
 * The row of an x axis below the plot. The texts are placed by their baseline,
 * counted from the top of the row.
 * @typedef {object} XRow
 * @property {number} top below the plot
 * @property {number} height
 * @property {number} tickY
 * @property {number} periodY day, month or year the ticks belong to
 * @property {number} titleY
 */

/**
 * The strip a y axis takes beside the plot.
 * @typedef {object} YStrip
 * @property {number} left
 * @property {number} width
 */

const MARGIN = 20;
const BOTTOM_WITHOUT_AXES = 60;
const X_ROW = { height: 50, tickY: 26, periodY: 0, titleY: 40 };
const X_DATE_ROW = { height: 70, tickY: 22, periodY: 38, titleY: 60 };
/** What a y axis needs besides the tick labels, */
const Y_STRIP_PX = 24;
/** which are not measured but estimated, and may take so much. */
const CHARACTER_PX = 6;
const MAX_LABEL_PX = 100;

/**
 * @param {YAxisConfig} axis
 * @param {number} height
 * @param {readonly string[] | undefined} categories
 */
function yStripWidth({ min, max, scale }, height, categories) {
	let labels = categories;
	if (!labels && scale === "log") {
		const log = calcLogTicks(min, max, height, Y_TICK_SPACING_PX);
		labels = log.ticks
			.filter((at) => at >= min && at <= max)
			.map((at) => formatAxisLabel(at, log.precision));
	}
	if (!labels) {
		const count = Math.max(2, Math.floor(height / Y_TICK_SPACING_PX));
		const precision = calcNumericPrecision(calcNumericStep(max - min, count));
		labels = [min, max].map((at) => formatAxisLabel(at, precision));
	}
	const longest = labels.reduce((n, label) => Math.max(n, label.length), 1);
	return Math.min(MAX_LABEL_PX, longest * CHARACTER_PX) + Y_STRIP_PX;
}

/**
 * @param {readonly SeriesConfig[]} series
 * @param {readonly Dataset[]} datasets
 * @param {XAxisConfig[]} allXAxes
 * @param {YAxisConfig[]} allYAxes
 * @param {number} width
 * @param {number} height
 */
export function chartLayout(
	series,
	datasets,
	allXAxes,
	allYAxes,
	width,
	height,
) {
	const plottedIds = new Set(series.map((s) => s.sourceId));
	const plotted = datasets.filter((ds) => plottedIds.has(ds.id));

	// In the order of their first dataset.
	const xAxes = [...new Set(plotted.map((ds) => ds.xAxisId))].flatMap(
		(id) => allXAxes.find((axis) => axis.id === id) ?? [],
	);
	const yAxes = allYAxes.filter((axis) =>
		series.some((s) => s.yAxisId === axis.id),
	);
	const leftAxes = yAxes.filter((axis) => axis.position === "left");
	const rightAxes = yAxes.filter((axis) => axis.position === "right");
	const xCategories = computeXAxisCategoryLabels(plottedIds, datasets, allXAxes);
	const yCategories = computeYAxisCategoryLabels(series, datasets);

	/** One below the other. @type {Record<string, XRow>} */
	const xRows = {};
	let top = 0;
	for (const axis of xAxes) {
		const row = axis.xMode === "date" ? X_DATE_ROW : X_ROW;
		xRows[axis.id] = { ...row, top };
		top += row.height;
	}

	/** Outwards from the plot, side by side. @type {Record<string, YStrip>} */
	const yStrips = {};
	/** @param {YAxisConfig} axis */
	const widthOf = (axis) => yStripWidth(axis, height, yCategories.get(axis.id));
	let left = MARGIN;
	for (const axis of leftAxes.toReversed()) {
		yStrips[axis.id] = { left, width: widthOf(axis) };
		left += yStrips[axis.id].width;
	}
	let right = width - MARGIN;
	for (const axis of rightAxes.toReversed()) {
		right -= widthOf(axis);
		yStrips[axis.id] = { left: right, width: widthOf(axis) };
	}

	const padding = {
		top: MARGIN,
		right: width - right,
		bottom: top || BOTTOM_WITHOUT_AXES,
		left,
	};
	return {
		width,
		height,
		padding,
		chartWidth: Math.max(0, right - left),
		chartHeight: Math.max(0, height - padding.top - padding.bottom),
		/** The datasets with a series on the chart. */
		plotted,
		/** The axes in use. */
		xAxes,
		yAxes,
		leftAxes,
		rightAxes,
		xRows,
		yStrips,
		xCategories,
		yCategories,
	};
}

/**
 * The title of an axis as the plot shows it.
 * @param {XAxisConfig | YAxisConfig} axis
 * @param {ChartLayout} layout
 * @param {readonly SeriesConfig[]} series
 */
export function axisTitle(axis, { plotted }, series) {
	if (!("xMode" in axis))
		return yAxisTitleText(
			axis.title,
			series.filter((s) => s.yAxisId === axis.id),
		);
	const columns = plotted
		.filter((ds) => ds.xAxisId === axis.id)
		.map((ds) => ds.xAxisColumn);
	return axis.name || [...new Set(columns)].join(" / ");
}

/**
 * Everything the renderer needs to know besides the data and the axis ranges.
 * @param {ChartLayout} layout
 * @param {readonly SeriesConfig[]} series
 * @param {Theme} theme
 * @param {{ dpr: number, pixelWidth: number, pixelHeight: number }} pixels
 * @returns {SceneContext}
 */
export function sceneContext(layout, series, theme, pixels) {
	const { width, height, padding, plotted, xRows, yStrips } = layout;
	const color = theme.labelColor;
	return {
		width,
		height,
		padding,
		...pixels,
		theme,
		xAxes: layout.xAxes.map((axis) => {
			const { id, xMode, showGrid } = axis;
			const categories = layout.xCategories.get(id);
			const ids = plotted.filter((ds) => ds.xAxisId === id).map((ds) => ds.id);
			const colors = new Set(
				series.filter((s) => ids.includes(s.sourceId)).map((s) => s.lineColor),
			);
			return {
				id,
				xMode,
				showGrid,
				categoryLabels: categories?.labels,
				categoryTicks: categories?.ticks,
				// In the colour of its series if they share one.
				title: {
					text: axisTitle(axis, layout, series),
					color: colors.size === 1 ? [...colors][0] : color,
				},
				row: xRows[id],
			};
		}),
		yAxes: layout.yAxes.map(({ id, position, showGrid, title }) => ({
			id,
			isLeft: position === "left",
			showGrid,
			categoryLabels: layout.yCategories.get(id),
			title: yAxisTitleParts(
				title,
				series.filter((s) => s.yAxisId === id),
				color,
			).flatMap((part, i) =>
				i > 0 ? [{ text: Y_TITLE_SEPARATOR, color }, part] : [part],
			),
			strip: yStrips[id],
		})),
	};
}

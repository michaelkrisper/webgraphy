// Where everything on the plot goes, worked out from the axes in use.

import { yAxisTitleText } from "../utils/yAxisTitle.js";
import {
	computeAxisOffsets,
	measureYAxisGutter,
	sumGutterTotals,
} from "./axisGutters.js";
import { xAxisTitle } from "./buildXAxisLayout.js";
import {
	computeXAxisCategoryLabels,
	computeYAxisCategoryLabels,
} from "./categoryLabels.js";
import { computeXAxesMetrics } from "./xAxisMetrics.js";

/** @import { Dataset, SeriesConfig, XAxisConfig, YAxisConfig } from "../services/persistence.js" */
/** @import { Theme } from "../themes.js" */
/** @import { SceneContext } from "./frameScene.js" */

/** @typedef {ReturnType<typeof chartLayout>} ChartLayout */

const MARGIN = 20;
const BOTTOM_WITHOUT_AXES = 60;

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

	/** @type {Record<string, { total: number, label: number }>} */
	const gutters = {};
	for (const axis of yAxes)
		gutters[axis.id] = measureYAxisGutter(axis, height, yCategories.get(axis.id));
	const xRows = computeXAxesMetrics(xAxes);
	const padding = {
		top: MARGIN,
		right: MARGIN + sumGutterTotals(rightAxes, gutters),
		bottom:
			xRows.reduce((sum, row) => sum + row.height, 0) || BOTTOM_WITHOUT_AXES,
		left: MARGIN + sumGutterTotals(leftAxes, gutters),
	};

	return {
		width,
		height,
		padding,
		chartWidth: Math.max(0, width - padding.left - padding.right),
		chartHeight: Math.max(0, height - padding.top - padding.bottom),
		/** The datasets with a series on the chart. */
		plotted,
		/** The axes in use. */
		xAxes,
		yAxes,
		leftAxes,
		rightAxes,
		gutters,
		leftOffsets: computeAxisOffsets(leftAxes, gutters),
		rightOffsets: computeAxisOffsets(rightAxes, gutters),
		xRows,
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
export const axisTitle = (axis, layout, series) =>
	"xMode" in axis
		? xAxisTitle(
				axis,
				layout.plotted.filter((ds) => ds.xAxisId === axis.id),
			)
		: yAxisTitleText(
				axis.title,
				series.filter((s) => s.yAxisId === axis.id),
			);

/**
 * Everything the renderer needs to know besides the data and the axis ranges.
 * @param {ChartLayout} layout
 * @param {readonly SeriesConfig[]} series
 * @param {Theme} theme
 * @param {{ dpr: number, pixelWidth?: number, pixelHeight?: number }} pixels
 * @returns {SceneContext}
 */
export function sceneContext(layout, series, theme, pixels) {
	const { width, height, padding, plotted, xAxes, yAxes } = layout;
	/** @param {readonly SeriesConfig[]} list */
	const slim = (list) =>
		list.map(({ name, yColumn, lineColor }) => ({ name, yColumn, lineColor }));
	/** @param {string} id */
	const datasetsOn = (id) => plotted.filter((ds) => ds.xAxisId === id);

	return {
		...pixels,
		width,
		height,
		padding,
		axisLayout: layout.gutters,
		xAxesMetrics: layout.xRows,
		leftOffsets: layout.leftOffsets,
		rightOffsets: layout.rightOffsets,
		axisColor: theme.axisColor,
		zeroLineColor: theme.zeroLineColor,
		gridColor: theme.gridColor,
		plotBg: theme.plotBg,
		labelColor: theme.labelColor,
		secLabelBg: theme.secLabelBg,
		fontFamily: theme.fontFamily,
		seriesByXAxisId: Object.fromEntries(
			xAxes.map(({ id }) => {
				const ids = new Set(datasetsOn(id).map((ds) => ds.id));
				// Series of the same name count once.
				const byName = new Map();
				for (const s of series) {
					const name = s.name || s.yColumn;
					if (ids.has(s.sourceId) && !byName.has(name)) byName.set(name, s);
				}
				return [id, slim([...byName.values()])];
			}),
		),
		seriesByYAxisId: Object.fromEntries(
			yAxes.map(({ id }) => [id, slim(series.filter((s) => s.yAxisId === id))]),
		),
		xAxesMeta: xAxes.map((axis) => {
			const categories = layout.xCategories.get(axis.id);
			return {
				id: axis.id,
				name: axis.name,
				showGrid: axis.showGrid,
				xMode: axis.xMode,
				scale: axis.scale,
				columnNames: datasetsOn(axis.id).map((ds) => ds.xAxisColumn),
				categoryLabels: categories?.labels,
				categoryTicks: categories?.ticks,
			};
		}),
		yAxesMeta: yAxes.map((axis) => ({
			id: axis.id,
			name: axis.name,
			color: axis.color,
			position: axis.position,
			showGrid: axis.showGrid,
			scale: axis.scale,
			categoryLabels: layout.yCategories.get(axis.id),
			title: axis.title,
		})),
	};
}

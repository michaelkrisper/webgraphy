/** @import { Dataset, XAxisConfig } from "../services/persistence.js" */
import {
	calcCategoricalTicks,
	calcLogTicks,
	calcNumericPrecision,
	calcNumericStep,
	calcNumericTicks,
} from "../utils/axisCalculations.js";
import {
	generateSecondaryLabels,
	generateTimeTicks,
	getTimeStep,
} from "../utils/time.js";
/** @import { XAxisLayout } from "./chartTypes.js" */

/** Px between x tick labels; the linear path derives its tick count from it. */
const X_TICK_SPACING_PX = 60;

/**
 * The name the user gave the axis, else the columns on it.
 * @param {Pick<XAxisConfig, "name">} axis
 * @param {ReadonlyArray<Pick<Dataset, "xAxisColumn">>} datasets
 * @returns {string}
 */
export const xAxisTitle = (axis, datasets) =>
	axis.name || [...new Set(datasets.map((d) => d.xAxisColumn))].join(" / ");

/**
 * @param {XAxisConfig} axis
 * @param {number} chartWidth
 * @param {string} labelColor
 * @param {string[] | undefined} categoryLabels
 * @param {number[] | undefined} categoryTicks
 * @param {ReadonlyArray<Pick<Dataset, "xAxisColumn">>} datasets
 * @returns {XAxisLayout}
 */
export function buildXAxisLayout(
	axis,
	chartWidth,
	labelColor,
	categoryLabels,
	categoryTicks,
	// Only the column names are read (default title); the render worker
	// passes slim objects instead of full datasets.
	datasets,
) {
	const r = axis.max - axis.min;
	const isDate = axis.xMode === "date";
	const title = xAxisTitle(axis, datasets);
	const color = labelColor;
	if (r <= 0 || chartWidth <= 0)
		return {
			id: axis.id,
			min: axis.min,
			max: axis.max,
			showGrid: axis.showGrid,
			ticks: {
				result: [],
				step: 1,
				precision: 0,
				isXDate: /** @type {const} */ (false),
			},
			title,
			color,
			categoryLabels,
			categoryTicks,
		};
	if (categoryLabels) {
		const result = categoryTicks
			? categoryTicks.filter((v) => v >= axis.min && v <= axis.max)
			: calcCategoricalTicks(axis.min, axis.max, categoryLabels.length);
		return {
			id: axis.id,
			min: axis.min,
			max: axis.max,
			showGrid: axis.showGrid,
			ticks: {
				result,
				step: 1,
				precision: 0,
				isXDate: /** @type {const} */ (false),
			},
			title,
			color,
			categoryLabels,
			categoryTicks,
		};
	}
	if (axis.scale === "log") {
		const lt = calcLogTicks(axis.min, axis.max, chartWidth, X_TICK_SPACING_PX);
		return {
			id: axis.id,
			min: axis.min,
			max: axis.max,
			showGrid: axis.showGrid,
			scale: "log",
			ticks: {
				result: lt.ticks,
				minorTicks: lt.minorTicks,
				step: lt.actualStep,
				precision: lt.precision,
				isXDate: /** @type {const} */ (false),
			},
			title,
			color,
		};
	}
	if (!isDate) {
		const step = calcNumericStep(
			r,
			Math.max(2, Math.floor(chartWidth / X_TICK_SPACING_PX)),
		);
		if (step <= 0)
			return {
				id: axis.id,
				min: axis.min,
				max: axis.max,
				showGrid: axis.showGrid,
				ticks: {
					result: [],
					step: 1,
					precision: 0,
					isXDate: /** @type {const} */ (false),
				},
				title,
				color,
			};
		const precision = calcNumericPrecision(step);
		return {
			id: axis.id,
			min: axis.min,
			max: axis.max,
			showGrid: axis.showGrid,
			ticks: {
				result: calcNumericTicks(axis.min, axis.max, step),
				step,
				precision,
				isXDate: /** @type {const} */ (false),
			},
			title,
			color,
		};
	} else {
		const ts = getTimeStep(r, Math.max(2, Math.floor(chartWidth / 80)));
		return {
			id: axis.id,
			min: axis.min,
			max: axis.max,
			showGrid: axis.showGrid,
			ticks: {
				result: generateTimeTicks(axis.min, axis.max, ts),
				isXDate: /** @type {const} */ (true),
				secondaryLabels: generateSecondaryLabels(
					axis.min,
					axis.max,
					ts,
					chartWidth,
				),
			},
			title,
			color,
		};
	}
}

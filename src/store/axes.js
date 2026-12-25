// The nine x and nine y axes and how they follow the data plotted on them.

import { AXIS_EPSILON } from "../utils/axisCalculations.js";
import { DEFAULT_X_AXIS_ID } from "../utils/axisId.js";
import { logSafeRange, positiveBounds } from "../utils/axisScale.js";
/** @import { AxisScale } from "../utils/axisScale.js" */
import { getColumnIndex, isFiniteRange, xModeFor } from "../utils/columns.js";
/** @import { DataColumn, Dataset, XAxisConfig, YAxisConfig } from "../services/persistence.js" */
/** @import { Workspace } from "./graphStore.js" */

/** @typedef {{ min: number, max: number }} Range */

const SLOTS = [1, 2, 3, 4, 5, 6, 7, 8, 9];

/** @returns {{ xAxes: XAxisConfig[], yAxes: YAxisConfig[] }} */
export const unusedAxes = () => ({
	xAxes: SLOTS.map((n) => ({
		id: `axis-${n}`,
		name: "",
		min: 0,
		max: 100,
		showGrid: n === 1,
		xMode: "numeric",
		scale: "linear",
	})),
	yAxes: SLOTS.map((n) => ({
		id: `axis-${n}`,
		name: `Axis ${n}`,
		min: 0,
		max: 100,
		position: n % 2 === 1 ? "left" : "right",
		color: "#475569",
		showGrid: n === 1,
		scale: "linear",
	})),
});

/**
 * Loading drops invalid axes, but every slot has to exist.
 * @param {Pick<Workspace, "xAxes" | "yAxes">} saved
 */
export function withAllAxes({ xAxes, yAxes }) {
	const defaults = unusedAxes();
	/** @template {{ id: string }} A @param {A[]} axes @param {A[]} all */
	const complete = (axes, all) => [
		...axes,
		...all.filter(({ id }) => !axes.some((axis) => axis.id === id)),
	];
	return {
		xAxes: complete(xAxes, defaults.xAxes),
		yAxes: complete(yAxes, defaults.yAxes),
	};
}

/** @param {Dataset} dataset */
const xAxisIdOf = (dataset) => dataset.xAxisId || DEFAULT_X_AXIS_ID;

/** @param {Dataset} dataset @returns {DataColumn | undefined} */
export const xColumnOf = (dataset) =>
	dataset.data[getColumnIndex(dataset, dataset.xAxisColumn)];

/**
 * The x axes after `dataset` was put on its one: that shows the whole x
 * column. A log axis stays one only for numbers, and shows the positive ones.
 * @param {XAxisConfig[]} xAxes
 * @param {Dataset} dataset
 */
export function fitXAxisTo(xAxes, dataset) {
	const column = xColumnOf(dataset);
	// A column without a single number has no range.
	const range =
		column && isFiniteRange(column.bounds) ? column.bounds : { min: 0, max: 100 };
	const xMode = xModeFor(column);
	return xAxes.map((axis) => {
		if (axis.id !== dataset.xAxisId) return axis;
		if (axis.scale !== "log") return { ...axis, ...range, xMode };
		if (xMode !== "numeric")
			return { ...axis, ...range, xMode, scale: /** @type {const} */ ("linear") };
		const positive = column ? positiveBounds(column.data, column.refPoint) : null;
		return { ...axis, ...logSafeRange(range.min, range.max, positive), xMode };
	});
}

/**
 * The range of the positive values plotted on an axis.
 * @param {Pick<Workspace, "datasets" | "series">} workspace
 * @param {"x" | "y"} kind
 * @param {string} id
 * @returns {Range | null}
 */
export function positiveRangeOn({ datasets, series }, kind, id) {
	const columns =
		kind === "x"
			? datasets.filter((d) => xAxisIdOf(d) === id).map(xColumnOf)
			: series
					.filter((s) => s.yAxisId === id)
					.map((s) => {
						const dataset = datasets.find((d) => d.id === s.sourceId);
						return dataset?.data[getColumnIndex(dataset, s.yColumn)];
					});
	const ranges = columns
		.map((column) => column && positiveBounds(column.data, column.refPoint))
		.filter((range) => !!range);
	if (ranges.length === 0) return null;
	return {
		min: Math.min(...ranges.map((range) => range.min)),
		max: Math.max(...ranges.map((range) => range.max)),
	};
}

/**
 * The axes with the ranges given by id; the same array if that changes nothing.
 * @template {{ id: string, min: number, max: number, scale?: AxisScale }} A
 * @param {A[]} axes
 * @param {Record<string, Range>} ranges
 */
export function withRanges(axes, ranges) {
	const next = axes.map((axis) => {
		const range = ranges[axis.id];
		return isFiniteRange(range) &&
			(axis.scale !== "log" || range.min > 0) &&
			(Math.abs(range.min - axis.min) > AXIS_EPSILON ||
				Math.abs(range.max - axis.max) > AXIS_EPSILON)
			? { ...axis, ...range }
			: axis;
	});
	return next.some((axis, i) => axis !== axes[i]) ? next : axes;
}

/**
 * An axis nothing is plotted on any more loses what described its old data (a
 * title, a log scale), so that the next data placed there starts clean. The
 * layout, side and grid, stays.
 * @param {Workspace} workspace
 */
export function releaseUnusedAxes({ datasets, series, xAxes, yAxes }) {
	const usedX = new Set(datasets.map(xAxisIdOf));
	const usedY = new Set(series.map((s) => s.yAxisId));
	const scale = /** @type {const} */ ("linear");
	return {
		xAxes: xAxes.map((axis) =>
			usedX.has(axis.id) || (!axis.name && axis.scale !== "log")
				? axis
				: { ...axis, name: "", scale },
		),
		yAxes: yAxes.map((axis) => {
			if (usedY.has(axis.id) || (axis.title === undefined && axis.scale !== "log"))
				return axis;
			return { ...axis, title: undefined, scale };
		}),
	};
}

/**
 * What is plotted on an axis, as text to compare.
 * @param {Workspace} workspace
 * @param {string} id
 */
const onXAxis = ({ datasets }, id) =>
	datasets
		.filter((d) => xAxisIdOf(d) === id)
		.map((d) => `${d.id}\u0000${d.xAxisColumn}`)
		.join("\n");
/** @param {Workspace} workspace @param {string} id */
const onYAxis = ({ series }, id) =>
	series
		.filter((s) => s.yAxisId === id)
		.map((s) => `${s.sourceId}\u0000${s.yColumn}`)
		.sort()
		.join("\n");

/**
 * The axes of `target`, the workspace an undo or redo brings back, but where
 * the user is looking now. Only an axis that gets other data, or another scale,
 * which gives its range another meaning, goes back to the range it had.
 * @param {Workspace} current
 * @param {Workspace} target
 */
export function axesWhereTheUserIs(current, target) {
	/**
	 * @template {{ id: string, min: number, max: number, scale?: AxisScale }} A
	 * @param {A[]} axes
	 * @param {A[]} now
	 * @param {typeof onXAxis} on
	 */
	const keepRanges = (axes, now, on) =>
		axes.map((axis) => {
			const shown = now.find(({ id }) => id === axis.id);
			return !shown ||
				(shown.scale ?? "linear") !== (axis.scale ?? "linear") ||
				(shown.min === axis.min && shown.max === axis.max) ||
				on(current, axis.id) !== on(target, axis.id)
				? axis
				: { ...axis, min: shown.min, max: shown.max };
		});
	return {
		xAxes: keepRanges(target.xAxes, current.xAxes, onXAxis),
		yAxes: keepRanges(target.yAxes, current.yAxes, onYAxis),
	};
}

// Choosing the ranges for the user: to show all data, one axis or each axis
// in a slice of its own, and to bring new data into view.

import { fitRange, xExtent, yExtent } from "../chart/autoScale.js";
import { fitForNewSeries } from "../chart/newSeriesFit.js";
import { graphStore } from "../store/graphStore.js";
import { plotLayout, shareOf } from "./plot.js";
import { acceptCommands, moveTo, targetOf } from "./viewport.js";

/** @import { SeriesConfig, XAxisConfig, YAxisConfig } from "../services/persistence.js" */
/** @import { Range } from "../chart/ranges.js" */
/** @import { Kind, Ranges } from "./viewport.js" */

const datasetsById = () =>
	new Map(graphStore.getState().datasets.map((ds) => [ds.id, ds]));

/** @param {string} id */
const seriesOn = (id) =>
	graphStore.getState().series.filter((s) => s.yAxisId === id);

/**
 * The fitted ranges of those axes that have something to show.
 * @template {XAxisConfig | YAxisConfig} A
 * @param {readonly A[]} axes
 * @param {(axis: A) => Range | undefined} extentOf
 * @param {(axis: A) => [slice: number, count: number]} [place]
 * @returns {Ranges}
 */
const fitted = (axes, extentOf, place = () => [0, 1]) =>
	Object.fromEntries(
		axes.flatMap((axis) => {
			const extent = extentOf(axis);
			if (!extent) return [];
			return [[axis.id, fitRange(extent, axis.scale === "log", ...place(axis))]];
		}),
	);

/** @param {XAxisConfig} axis */
const wholeX = (axis) =>
	xExtent(
		axis,
		plotLayout().plotted.filter((ds) => ds.xAxisId === axis.id),
	);

/** @param {YAxisConfig} axis */
const wholeY = (axis) => yExtent(axis, seriesOn(axis.id), datasetsById());

/** @param {YAxisConfig} axis */
const visibleY = (axis) =>
	yExtent(
		axis,
		seriesOn(axis.id),
		datasetsById(),
		Object.fromEntries(
			plotLayout().xAxes.map(({ id }) => [id, targetOf("x", id)]),
		),
	);

/** @param {{ record?: boolean }} [options] */
export function fitAll(options) {
	const { xAxes, yAxes } = plotLayout();
	moveTo({ x: fitted(xAxes, wholeX), y: fitted(yAxes, wholeY) }, options);
}
acceptCommands(() => fitAll());

/** Every y axis in its own horizontal slice, in the order of the series. */
export function fitStacked() {
	const { yAxes } = plotLayout();
	const order = [
		...new Set(graphStore.getState().series.map((s) => s.yAxisId)),
	].filter((id) => yAxes.some((axis) => axis.id === id));
	moveTo({
		y: fitted(yAxes, visibleY, ({ id }) => [order.indexOf(id), order.length]),
	});
}

/**
 * Fits one axis. For a y axis the point decides how: to the visible data, in
 * the upper or lower third with room for a second curve on the other side.
 * @param {Kind} kind
 * @param {string} id
 * @param {{ x: number, y: number }} [point] in the plot
 */
export function fitAxis(kind, id, point) {
	const layout = plotLayout();
	if (kind === "x") {
		moveTo({
			x: fitted(
				layout.xAxes.filter((a) => a.id === id),
				wholeX,
			),
		});
		return;
	}
	const height = point ? shareOf(point).y : 0.5;
	/** @type {[number, number]} */
	const place = height > 2 / 3 ? [0, 2] : height < 1 / 3 ? [1, 2] : [0, 1];
	moveTo({
		y: fitted(
			layout.yAxes.filter((a) => a.id === id),
			point ? visibleY : wholeY,
			() => place,
		),
	});
}

/** The series as of the last look. @type {readonly SeriesConfig[]} */
let known = [];

/** Brings data into view: newly added, or when none is left on screen. A view
 * the user has chosen is not touched where that is not needed. */
export function fitNewData() {
	const { series, xAxes, yAxes, isLoaded } = graphStore.getState();
	if (!isLoaded) return;
	const before = known;
	known = series;
	if (series.length === 0) return;
	if (before.length === 0 || !anyDataInView()) {
		fitAll({ record: false });
		return;
	}
	/** @param {Kind} kind @param {readonly (XAxisConfig | YAxisConfig)[]} axes */
	const heading = (kind, axes) =>
		axes.map((axis) => ({ ...axis, ...targetOf(kind, axis.id) }));
	const fit = fitForNewSeries(
		before,
		series,
		datasetsById(),
		heading("y", yAxes),
		heading("x", xAxes),
	);
	if (Object.keys(fit.x).length + Object.keys(fit.y).length > 0)
		moveTo(fit, { record: false });
}

function anyDataInView() {
	const { xAxes, plotted } = plotLayout();
	return xAxes.some((axis) => {
		const extent = xExtent(
			axis,
			plotted.filter((ds) => ds.xAxisId === axis.id),
		);
		const range = targetOf("x", axis.id);
		return extent && extent.min <= range.max && extent.max >= range.min;
	});
}

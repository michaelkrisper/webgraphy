/*
 * What the plot shows besides the series: grid, axes and their text, as plain
 * shapes and labels in CSS pixels.
 */

import {
	calcLogTicks,
	calcNumericPrecision,
	calcNumericStep,
	calcNumericTicks,
	formatAxisLabel,
	Y_TICK_SPACING_PX,
} from "../utils/axisCalculations.js";
import { getAxisById } from "../utils/axisId.js";
import { axisFraction } from "../utils/axisScale.js";
import { fitText } from "../utils/measureText.js";
import {
	generateSecondaryLabels,
	generateTimeTicks,
	getTimeStep,
} from "../utils/time.js";

/** @import { XAxisConfig } from "../services/persistence.js" */
/** @import { Theme } from "../themes.js" */
/** @import { AxisScale } from "../utils/axisScale.js" */
/** @import { SecondaryLabel } from "../utils/time.js" */
/** @import { XRow, YStrip } from "./chartLayout.js" */

/**
 * An axis and what of it is visible.
 * @typedef {object} AxisRange
 * @property {string} id
 * @property {number} min
 * @property {number} max
 * @property {AxisScale} [scale]
 */

/**
 * @typedef {object} TextPart
 * @property {string} text
 * @property {string} color
 */

/**
 * @typedef {object} SceneXAxis
 * @property {string} id
 * @property {XAxisConfig["xMode"]} xMode
 * @property {boolean} showGrid
 * @property {string[]} [categoryLabels]
 * @property {number[]} [categoryTicks] where the labels are; 0, 1, 2 … if absent
 * @property {TextPart} title
 * @property {XRow} row
 */

/**
 * @typedef {object} SceneYAxis
 * @property {string} id
 * @property {boolean} isLeft
 * @property {boolean} showGrid
 * @property {string[]} [categoryLabels]
 * @property {TextPart[]} title
 * @property {YStrip} strip
 */

/**
 * All that is known before the ranges are.
 * @typedef {object} SceneContext
 * @property {number} width
 * @property {number} height
 * @property {{ top: number, right: number, bottom: number, left: number }} padding
 * @property {Theme} theme
 * @property {SceneXAxis[]} xAxes
 * @property {SceneYAxis[]} yAxes
 */

/**
 * Lines or filled triangles of one colour.
 * @typedef {object} Shape
 * @property {boolean} filled
 * @property {string} color
 * @property {number} opacity
 * @property {number} width of the lines
 * @property {number[]} points x, y, x, y …
 */

/**
 * @typedef {object} Label
 * @property {TextPart[]} parts one behind the other
 * @property {number} size
 * @property {boolean} bold
 * @property {number} x
 * @property {number} y
 * @property {"left" | "center" | "right"} align
 * @property {"alphabetic" | "middle"} baseline
 * @property {-1 | 0 | 1} turn by a quarter around (x, y)
 */

/** Of a text at the given size in the font of the plot. @typedef {(text: string, size: number, bold: boolean) => number} MeasureText */

const X_TICK_SPACING_PX = 60;
const DATE_TICK_SPACING_PX = 80;
const X_TICK_PX = 6;
const Y_TICK_PX = 5;
/** Axes reach this far beyond the plot, */
const TIP_PX = 8;
/** and end in an arrow this long. */
const ARROW_PX = 6;
const TICK_TEXT_PX = 9;
const PERIOD_TEXT_PX = 10;
const TITLE_TEXT_PX = 12;
/** Between two labels of the period row. */
const PERIOD_GAP_PX = 4;

/**
 * @typedef {object} Ticks
 * @property {{ at: number, label: string }[]} major
 * @property {number[]} minor unlabelled, on log axes
 * @property {SecondaryLabel[]} periods below the ticks of a date axis
 */

/**
 * The ticks of an axis `length` pixels long, about `spacing` apart.
 * @param {AxisRange} range
 * @param {Partial<Pick<SceneXAxis, "xMode" | "categoryLabels" | "categoryTicks">>} axis
 * @param {number} length
 * @param {number} spacing
 * @returns {Ticks}
 */
export function axisTicks({ min, max, scale }, axis, length, spacing) {
	const { categoryLabels, categoryTicks } = axis;
	/** @param {number} at */
	const isInside = (at) => at >= min && at <= max;
	/** @type {Ticks} */
	const ticks = { major: [], minor: [], periods: [] };
	/** @param {number[]} values @param {number} precision */
	const label = (values, precision) => {
		for (const at of values)
			if (isInside(at))
				ticks.major.push({ at, label: formatAxisLabel(at, precision) });
		return ticks;
	};

	if (!(max > min) || length <= 0) return ticks;
	if (categoryLabels) {
		if (categoryTicks) {
			categoryTicks.forEach((at, i) => {
				if (isInside(at)) ticks.major.push({ at, label: categoryLabels[i] });
			});
			return ticks;
		}
		const end = Math.min(categoryLabels.length - 1, Math.floor(max));
		for (let at = Math.max(0, Math.ceil(min)); at <= end; at++)
			ticks.major.push({ at, label: categoryLabels[at] });
		return ticks;
	}
	if (scale === "log") {
		const log = calcLogTicks(min, max, length, spacing);
		ticks.minor = log.minorTicks.filter(isInside);
		return label(log.ticks, log.precision);
	}
	if (axis.xMode === "date") {
		const count = Math.max(2, Math.floor(length / DATE_TICK_SPACING_PX));
		const step = getTimeStep(max - min, count);
		for (const { timestamp, label } of generateTimeTicks(min, max, step))
			if (isInside(timestamp)) ticks.major.push({ at: timestamp, label });
		ticks.periods = generateSecondaryLabels(min, max, step, length);
		return ticks;
	}
	const step = calcNumericStep(
		max - min,
		Math.max(2, Math.floor(length / spacing)),
	);
	return label(calcNumericTicks(min, max, step), calcNumericPrecision(step));
}

/**
 * @param {SceneContext} context
 * @param {readonly AxisRange[]} xRanges
 * @param {readonly AxisRange[]} yRanges
 * @param {MeasureText} measure
 * @returns {{ shapes: Shape[], labels: Label[] }}
 */
export function buildScene(context, xRanges, yRanges, measure) {
	const { width, height, padding, theme } = context;
	const { left, top } = padding;
	const right = width - padding.right;
	const bottom = height - padding.bottom;

	/** @param {string} color @returns {Shape} */
	const lines = (color, opacity = 1, width = 1) => ({
		filled: false,
		color,
		opacity,
		width,
		points: [],
	});
	/** @param {string} color @returns {Shape} */
	const surface = (color) => ({ ...lines(color), filled: true });
	const minorGrid = lines(theme.gridColor, 0.4);
	const grid = lines(theme.gridColor);
	const zeros = lines(theme.zeroLineColor, 1, 1.5);
	const axes = lines(theme.axisColor);
	const zeroTips = surface(theme.zeroLineColor);
	const tips = surface(theme.axisColor);
	const periodBoxes = surface(theme.secLabelBg);
	const periodMarks = surface(theme.labelColor);

	/** @param {Shape} tips @param {number} x @param {number} y */
	const pointRight = ({ points }, x, y) => {
		const back = x - ARROW_PX;
		points.push(x, y, back, y - ARROW_PX / 2, back, y + ARROW_PX / 2);
	};
	/** @param {Shape} tips @param {number} x @param {number} y */
	const pointUp = ({ points }, x, y) => {
		const back = y + ARROW_PX;
		points.push(x, y, x - ARROW_PX / 2, back, x + ARROW_PX / 2, back);
	};
	/** @param {Shape} boxes @param {number} x @param {number} y @param {number} w @param {number} h */
	const box = ({ points }, x, y, w, h) =>
		points.push(x, y, x + w, y, x, y + h, x, y + h, x + w, y, x + w, y + h);

	/** @type {Label[]} */
	const labels = [];
	/**
	 * @param {TextPart[]} parts
	 * @param {number} size
	 * @param {number} x
	 * @param {number} y
	 * @param {Label["align"]} align
	 * @param {Partial<Label>} [more]
	 */
	const write = (parts, size, x, y, align, more) =>
		labels.push({
			parts,
			size,
			bold: size > TICK_TEXT_PX,
			x,
			y,
			align,
			baseline: "alphabetic",
			turn: 0,
			...more,
		});
	/** The title as far as it fits. @param {TextPart[]} parts @param {number} room */
	const fitTitle = (parts, room) => {
		/** @type {TextPart[]} */
		const fitting = [];
		for (const part of parts) {
			const text = fitText(part.text, room, measure, TITLE_TEXT_PX, true);
			if (text) fitting.push({ ...part, text });
			if (text !== part.text) break;
			room -= measure(text, TITLE_TEXT_PX, true);
		}
		return fitting;
	};
	const color = theme.labelColor;

	/**
	 * @param {AxisRange | undefined} range
	 * @param {SceneXAxis | SceneYAxis} axis
	 */
	const crossesZero = (range, axis) =>
		range &&
		axis.showGrid &&
		!axis.categoryLabels &&
		range.min <= 0 &&
		range.max >= 0 &&
		range.max > range.min;

	axes.points.push(left, top, left, bottom, left, top, right, top);
	axes.points.push(right, top, right, bottom);

	context.xAxes.forEach((axis, index) => {
		const { row } = axis;
		const y = bottom + row.top;
		axes.points.push(left, y, right + TIP_PX, y);
		pointRight(tips, right + TIP_PX, y);
		write(
			fitTitle([axis.title], right - left),
			TITLE_TEXT_PX,
			(left + right) / 2,
			y + row.titleY,
			"center",
		);

		const range = getAxisById(xRanges, axis.id);
		if (!range) return;
		const { min, max } = range;
		const log = range.scale === "log";
		const ticks = axisTicks(range, axis, right - left, X_TICK_SPACING_PX);
		const hasGrid = index === 0 && axis.showGrid;
		/** @param {number} at */
		const xOf = (at) => left + axisFraction(at, min, max, log) * (right - left);
		for (const { at, label } of ticks.major) {
			const x = xOf(at);
			axes.points.push(x, y, x, y + X_TICK_PX);
			if (hasGrid) grid.points.push(x, top, x, bottom);
			write([{ text: label, color }], TICK_TEXT_PX, x, y + row.tickY, "center");
		}
		for (const at of ticks.minor) {
			const x = xOf(at);
			axes.points.push(x, y, x, y + X_TICK_PX / 2);
			if (hasGrid) minorGrid.points.push(x, top, x, bottom);
		}
		if (index === 0 && crossesZero(range, axis)) {
			const x = xOf(0);
			zeros.points.push(x, bottom, x, top - TIP_PX);
			pointUp(zeroTips, x, top - TIP_PX);
		}

		const textY = y + row.periodY;
		/** Returns where the next one may begin. @param {string} label @param {number} x */
		const writePeriod = (label, x) => {
			const textWidth = measure(label, PERIOD_TEXT_PX, true);
			box(periodBoxes, x - 2, textY - 12, textWidth + 4, 14);
			write([{ text: label, color }], PERIOD_TEXT_PX, x, textY, "left");
			return x + textWidth + 2 + PERIOD_GAP_PX;
		};
		let underWay = "";
		let first = Infinity;
		let free = -Infinity;
		for (const { timestamp, label } of ticks.periods) {
			const start = xOf(timestamp);
			if (start < left) underWay = label;
			const from = start > left ? start - 1 : start + 3;
			if (start < left || start > right || from < free) continue;
			first = Math.min(first, from);
			if (start > left) box(periodMarks, start - 1, textY - 12, 2, 14);
			free = writePeriod(label, start + 5);
		}
		// At the left edge, if there is room before the first one.
		const end = left + 7 + measure(underWay, PERIOD_TEXT_PX, true);
		if (underWay && end + PERIOD_GAP_PX <= first) writePeriod(underWay, left + 5);
	});

	for (const axis of context.yAxes) {
		const { isLeft, strip } = axis;
		const x = isLeft ? strip.left + strip.width : strip.left;
		const out = isLeft ? -1 : 1;
		axes.points.push(x, bottom, x, top - TIP_PX);
		pointUp(tips, x, top - TIP_PX);
		write(
			fitTitle(axis.title, bottom - top),
			TITLE_TEXT_PX,
			x + out * (strip.width - 7.5),
			(top + bottom) / 2,
			"center",
			{ baseline: "middle", turn: out },
		);

		const range = getAxisById(yRanges, axis.id);
		if (!range) continue;
		const { min, max } = range;
		const log = range.scale === "log";
		const ticks = axisTicks(range, axis, bottom - top, Y_TICK_SPACING_PX);
		/** @param {number} at */
		const yOf = (at) => bottom - axisFraction(at, min, max, log) * (bottom - top);
		for (const { at, label } of ticks.major) {
			const y = yOf(at);
			axes.points.push(x, y, x + out * Y_TICK_PX, y);
			if (axis.showGrid) grid.points.push(left, y, right, y);
			write(
				[{ text: label, color }],
				TICK_TEXT_PX,
				x + out * 7,
				y,
				isLeft ? "right" : "left",
				{ baseline: "middle" },
			);
		}
		for (const at of ticks.minor) {
			const y = yOf(at);
			axes.points.push(x, y, x + (out * Y_TICK_PX) / 2, y);
			if (axis.showGrid) minorGrid.points.push(left, y, right, y);
		}
		if (crossesZero(range, axis)) {
			const y = yOf(0);
			zeros.points.push(left, y, right + TIP_PX, y);
			pointRight(zeroTips, right + TIP_PX, y);
		}
	}

	const shapes = [
		minorGrid,
		grid,
		zeros,
		axes,
		zeroTips,
		tips,
		periodBoxes,
		periodMarks,
	];
	return { shapes: shapes.filter((s) => s.points.length > 0), labels };
}

// src/utils/axisCalculations.js

import {
	formatFixed,
	formatSignificant,
	localizeExponential,
} from "./displayFormat.js";

/** Tolerance for floating-point axis bounds comparisons. */
export const AXIS_EPSILON = 1e-10;

export { DEFAULT_X_AXIS_ID, getAxisById } from "./axisId.js";

/**
 * Round a raw step size to a nice human-readable step.
 * @param {number} range
 * @param {number} maxTicks
 * @returns {number}
 */
export function calcNumericStep(range, maxTicks) {
	if (range <= 0) return 1;
	const raw = range / Math.max(1, maxTicks);
	const mag = 10 ** Math.floor(Math.log10(Math.abs(raw) || 1));
	const norm = raw / mag;
	return (norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10) * mag;
}

/**
 * Decimal places needed to display a step value.
 * @param {number} step
 * @returns {number}
 */
export function calcNumericPrecision(step) {
	return Math.min(20, Math.max(0, -Math.floor(Math.log10(step || 1))));
}

/**
 * `precision` sentinel for log-axis tick labels: values are formatted on
 * their own (plain decimals near 1, superscript powers of ten far from it)
 * instead of with a shared fixed decimal count.
 */
export const LOG_TICK_PRECISION = -1;

/** @type {Record<string, string>} */
const SUPERSCRIPT = {
	"-": "\u207B",
	0: "\u2070",
	1: "\u00B9",
	2: "\u00B2",
	3: "\u00B3",
	4: "\u2074",
	5: "\u2075",
	6: "\u2076",
	7: "\u2077",
	8: "\u2078",
	9: "\u2079",
};

/** @param {number} n */
const superscript = (n) => String(n).replace(/[-0-9]/g, (c) => SUPERSCRIPT[c]);

/**
 * Log tick label: 0.001 … 1000 as plain decimals, else 10⁶ / 2×10⁻⁵.
 * @param {number} val
 * @returns {string}
 */
export function formatLogTickLabel(val) {
	if (!(val > 0)) return formatAxisLabel(val, 0);
	let e = Math.floor(Math.log10(val));
	let m = Number((val / 10 ** e).toPrecision(6));
	if (m >= 10) {
		e++;
		m = Number((m / 10).toPrecision(6));
	}
	if (e >= -3 && e <= 3) return formatSignificant(val, 6, { grouping: false });
	return m === 1
		? `10${superscript(e)}`
		: `${formatSignificant(m, 6, { grouping: false })}\u00D710${superscript(e)}`;
}

/**
 * Tick label with `precision` decimals, in the display locale.
 * @param {number} val
 * @param {number} precision
 * @returns {string}
 */
export function formatAxisLabel(val, precision) {
	if (precision === LOG_TICK_PRECISION) return formatLogTickLabel(val);
	if (Math.abs(val) < 1e-12) return "0";
	const str = formatFixed(val, precision);
	if (str.length > 12) {
		return localizeExponential(val.toExponential(Math.min(precision, 4)));
	}
	return str;
}

/**
 * Generate categorical integer ticks 0..N-1 within [min,max].
 * @param {number} min
 * @param {number} max
 * @param {number} categoryCount
 * @returns {number[]}
 */
export function calcCategoricalTicks(min, max, categoryCount) {
	const lo = Math.max(0, Math.ceil(min));
	const hi = Math.min(categoryCount - 1, Math.floor(max));
	/** @type {number[]} */
	const ticks = [];
	for (let i = lo; i <= hi; i++) ticks.push(i);
	return ticks;
}

/** Hard cap on generated numeric ticks, guarding against pathological steps. */
const MAX_NUMERIC_TICKS = 200;

/**
 * Generate tick values from min to max for a given step.
 * @param {number} min
 * @param {number} max
 * @param {number} step
 * @returns {number[]}
 */
export function calcNumericTicks(min, max, step) {
	const first = Math.ceil((min - step) / step) * step;
	/** @type {number[]} */
	const ticks = [];
	for (let t = first; t <= max + step; t += step) {
		if (ticks.length > MAX_NUMERIC_TICKS) break;
		ticks.push(t);
	}
	return ticks;
}

/** Minimum px between log minor ticks (the 9→10 gap) for them to show. */
const LOG_MINOR_MIN_PX = 2;
/** Decade strides for sparse log axes, so labels land on round exponents. */
const LOG_DECADE_STRIDES = [1, 2, 3, 5, 10, 20, 25, 50, 100];

/**
 * @typedef {object} LogTicks
 * @property {number[]} ticks Labelled ticks (gridded).
 * @property {number[]} minorTicks Unlabelled ticks between them (short marks, light grid).
 * @property {number} precision LOG_TICK_PRECISION, or a decimal count for the linear fallback.
 * @property {number} actualStep
 */

/**
 * Ticks for a log axis spanning [min, max] (both > 0) over `spanPx` pixels,
 * keeping labels at least `minLabelPx` apart:
 * - many decades: every k-th decade labelled, the skipped ones minor;
 * - a few decades: each decade labelled (plus 2 and 5 when roomy), 2..9 minor;
 * - under about a decade (fewer than two labels would show): linear nice
 *   ticks on the value range, which are near-uniform over so short a span.
 * @param {number} min
 * @param {number} max
 * @param {number} spanPx
 * @param {number} minLabelPx
 * @returns {LogTicks}
 */
export function calcLogTicks(min, max, spanPx, minLabelPx) {
	const empty = { ticks: [], minorTicks: [], precision: 0, actualStep: 1 };
	if (!(min > 0) || !(max > min) || !(spanPx > 0)) return empty;
	const lo = Math.log10(min);
	const hi = Math.log10(max);
	if (!Number.isFinite(lo) || !Number.isFinite(hi)) return empty;
	const pxPerDecade = spanPx / (hi - lo);
	const eLo = Math.floor(lo);
	const eHi = Math.ceil(hi);
	/** @param {number} e */
	const decade = (e) => (e < 0 ? 1 / 10 ** -e : 10 ** e);

	if (pxPerDecade < minLabelPx) {
		const need = Math.ceil(minLabelPx / pxPerDecade);
		const stride =
			LOG_DECADE_STRIDES.find((k) => k >= need) ?? Math.ceil(need / 100) * 100;
		/** @type {number[]} */
		const ticks = [];
		/** @type {number[]} */
		const minorTicks = [];
		const showMinor = pxPerDecade >= LOG_MINOR_MIN_PX * 2;
		for (let e = Math.floor(eLo / stride) * stride; e <= eHi; e++) {
			if (e % stride === 0) ticks.push(decade(e));
			else if (showMinor) minorTicks.push(decade(e));
		}
		return {
			ticks,
			minorTicks,
			precision: LOG_TICK_PRECISION,
			actualStep: stride,
		};
	}

	const labelled = pxPerDecade * Math.log10(2) >= minLabelPx ? [1, 2, 5] : [1];
	const showMinor = pxPerDecade * Math.log10(10 / 9) >= LOG_MINOR_MIN_PX;
	/** @type {number[]} */
	const ticks = [];
	/** @type {number[]} */
	const minorTicks = [];
	let visible = 0;
	for (let e = eLo; e <= eHi; e++) {
		const base = decade(e);
		for (let m = 1; m <= 9; m++) {
			if (e === eHi && m > 1) break;
			const v = e < 0 ? m / 10 ** -e : m * base;
			if (labelled.includes(m)) {
				ticks.push(v);
				if (v >= min && v <= max) visible++;
			} else if (showMinor) {
				minorTicks.push(v);
			}
		}
	}
	if (visible >= 2) {
		return { ticks, minorTicks, precision: LOG_TICK_PRECISION, actualStep: 1 };
	}

	const step = calcNumericStep(
		max - min,
		Math.max(2, Math.floor(spanPx / minLabelPx)),
	);
	return {
		ticks: calcNumericTicks(min, max, step).filter((t) => t > 0),
		minorTicks: [],
		precision: calcNumericPrecision(step),
		actualStep: step,
	};
}

/** Px between y tick labels; the linear path derives its tick count from it. */
export const Y_TICK_SPACING_PX = 30;

/**
 * Full Y-axis tick calculation: returns ticks, precision, and actualStep.
 * @param {number} min
 * @param {number} max
 * @param {number} chartHeight
 * @param {number} [lockedStep]
 * @param {number} [categoryCount]
 * @returns {{ ticks: number[]; precision: number; actualStep: number; minorTicks?: number[] }}
 */
export function calcYAxisTicks(
	min,
	max,
	chartHeight,
	lockedStep,
	categoryCount,
	log = false,
) {
	const range = max - min;
	if (range <= 0) return { ticks: [], precision: 0, actualStep: 1 };
	if (log && categoryCount === undefined) {
		return calcLogTicks(min, max, chartHeight, Y_TICK_SPACING_PX);
	}
	if (categoryCount !== undefined) {
		return {
			ticks: calcCategoricalTicks(min, max, categoryCount),
			precision: 0,
			actualStep: 1,
		};
	}
	const step =
		lockedStep ??
		calcNumericStep(
			range,
			Math.max(2, Math.floor(chartHeight / Y_TICK_SPACING_PX)),
		);
	if (step <= 0) return { ticks: [], precision: 0, actualStep: 1 };
	const precision = calcNumericPrecision(step);
	return {
		ticks: calcNumericTicks(min, max, step),
		precision,
		actualStep: step,
	};
}

/*
 * Dashed lines need to know how far along the line each segment starts, so
 * they are drawn from a buffer of their own.
 */

/** @import { Runs } from "../utils/decimation.js" */

/** Per segment: from x and y to x and y, and the distance to its start. */
export const DASH_FLOATS = 5;

/**
 * @typedef {object} DashScale
 * @property {boolean} xLog
 * @property {boolean} yLog
 * @property {number} xScale device pixels per unit, per decade on a log axis
 * @property {number} yScale
 */

/**
 * The distance starts at 0 in every run, and again behind a sample that has no
 * place on a log axis, as the line breaks there.
 * @param {{ x: Float32Array, y: Float32Array, runs: Runs }} line
 * @param {number} xRef added to x
 * @param {number} yRef
 * @param {DashScale} scale
 */
export function dashSegments({ x, y, runs }, xRef, yRef, scale) {
	const { xLog, yLog, xScale, yScale } = scale;
	let count = 0;
	for (let r = 1; r < runs.length; r += 2) count += runs[r] - 1;
	const out = new Float32Array(count * DASH_FLOATS);
	let n = 0;
	for (let r = 0; r < runs.length; r += 2) {
		let along = 0;
		for (let i = runs[r]; i < runs[r] + runs[r + 1] - 1; i++) {
			out[n++] = x[i];
			out[n++] = y[i];
			out[n++] = x[i + 1];
			out[n++] = y[i + 1];
			out[n++] = along;
			const dx = xLog
				? Math.log10((xRef + x[i + 1]) / (xRef + x[i]))
				: x[i + 1] - x[i];
			const dy = yLog
				? Math.log10((yRef + y[i + 1]) / (yRef + y[i]))
				: y[i + 1] - y[i];
			const length = Math.sqrt((dx * xScale) ** 2 + (dy * yScale) ** 2);
			along = Number.isFinite(length) ? along + length : 0;
		}
	}
	return out;
}

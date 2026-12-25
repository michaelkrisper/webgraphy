// Measurement pins: click-placed cursors A and B, held in data coordinates
// so they stay on their samples through pan and zoom.

/** @import { SnapResult } from "../crosshair/computeSnap.js" */

/**
 * @typedef {object} PinPoint
 * @property {string} seriesId
 * @property {string} label
 * @property {string} color
 * @property {string} lineStyle
 * @property {string} pointStyle
 * @property {string} xAxisId
 * @property {string} yAxisId
 * @property {number} x World coordinates of the snapped sample on the series' own axes.
 * @property {number} y
 * @property {string} xLabel Tooltip-formatted x (date/category aware).
 * @property {string} [valueLabel] Category label of `y`, if the column is categorical.
 */

/**
 * @typedef {object} Pin
 * @property {string} xAxisId
 * @property {number} x
 * @property {PinPoint[]} points
 */

/**
 * @typedef {object} PinPair
 * @property {Pin | null} a
 * @property {Pin | null} b
 */

/** @typedef {"a" | "b"} PinId */

/** @type {PinPair} */
export const NO_PINS = { a: null, b: null };

/**
 * @param {SnapResult} snap
 * @returns {Pin}
 */
export function pinFromSnap(snap) {
	/** @type {PinPoint[]} */
	const points = [];
	for (const g of snap.entries) {
		for (const i of g.items) {
			points.push({
				seriesId: i.seriesId,
				label: i.label,
				color: i.color,
				lineStyle: i.lineStyle,
				pointStyle: i.pointStyle,
				xAxisId: i.xAxisId,
				yAxisId: i.yAxisId,
				x: i.xValue,
				y: i.value,
				xLabel: g.xLabel,
				valueLabel: i.valueLabel,
			});
		}
	}
	return { xAxisId: snap.snapXAxisId, x: snap.snapX, points };
}

/**
 * First click sets A, later clicks (re)place B so A stays the reference.
 * @param {PinPair} pins
 * @param {Pin} pin
 * @returns {PinPair}
 */
export function addPin(pins, pin) {
	return pins.a ? { a: pins.a, b: pin } : { a: pin, b: null };
}

/**
 * Removing A promotes B, so a lone pin is always A.
 * @param {PinPair} pins
 * @param {PinId} id
 * @returns {PinPair}
 */
export function removePin(pins, id) {
	return id === "a" ? { a: pins.b, b: null } : { a: pins.a, b: null };
}

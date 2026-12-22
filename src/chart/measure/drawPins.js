import { worldToScreen } from "../../utils/coords.js";
/** @import { AxisScale } from "../../utils/axisScale.js" */
/** @import { Pin, PinId, PinPair } from "./pins.js" */

/**
 * @typedef {object} AxisRange
 * @property {number} min
 * @property {number} max
 * @property {AxisScale} [scale]
 */
/**
 * @typedef {object} Padding
 * @property {number} top
 * @property {number} right
 * @property {number} bottom
 * @property {number} left
 */

/**
 * @typedef {object} PlotBox
 * @property {number} width
 * @property {number} height
 * @property {Padding} padding
 */

/**
 * Screen x of a world x on the given axis (NaN if unplaceable).
 * @param {number} x
 * @param {AxisRange} axis
 * @param {PlotBox} box
 * @returns {number}
 */
export function screenXOf(x, axis, box) {
	return worldToScreen(x, 0, {
		xMin: axis.min,
		xMax: axis.max,
		yMin: 0,
		yMax: 1,
		...box,
		xLog: axis.scale === "log",
	}).x;
}

/**
 * @param {number} y
 * @param {AxisRange} axis
 * @param {PlotBox} box
 * @returns {number}
 */
export function screenYOf(y, axis, box) {
	return worldToScreen(0, y, {
		xMin: 0,
		xMax: 1,
		yMin: axis.min,
		yMax: axis.max,
		...box,
		yLog: axis.scale === "log",
	}).y;
}

/**
 * @param {number} sx
 * @param {PlotBox} options
 */
const inPlotX = (sx, { width, padding }) =>
	Number.isFinite(sx) && sx >= padding.left && sx <= width - padding.right;
/**
 * @param {number} sy
 * @param {PlotBox} options
 */
const inPlotY = (sy, { height, padding }) =>
	Number.isFinite(sy) && sy >= padding.top && sy <= height - padding.bottom;

/**
 * Screen x of the pin's cursor line on its x axis, or null when it lies
 * outside the plot (scrolled away, or unplaceable on a log axis).
 * @param {Pin} pin
 * @param {(id: string) => AxisRange | undefined} xRange
 * @param {PlotBox} box
 * @returns {number | null}
 */
export function pinScreenX(pin, xRange, box) {
	const axis = xRange(pin.xAxisId);
	if (!axis) return null;
	const sx = screenXOf(pin.x, axis, box);
	return inPlotX(sx, box) ? sx : null;
}

/**
 * @typedef {object} DrawPinsParamsOwn
 * @property {HTMLCanvasElement | null} canvas
 * @property {PinPair} pins
 * @property {(id: string) => AxisRange | undefined} xRange
 * @property {(id: string) => AxisRange | undefined} yRange
 * @property {string} lineColor
 * @property {string} plotBg
 */

/** @typedef {PlotBox & DrawPinsParamsOwn} DrawPinsParams */

const MARKER_RADIUS = 4;

/**
 * Draws the pinned cursor lines and their sample markers on the 2D overlay
 * canvas. Called from the viewport rAF loop, so pins track pan/zoom without
 * renders. Returns each pin's line x (null if off-plot) for the tags.
 * @param {DrawPinsParams} options
 * @returns {Record<PinId, number | null>}
 */
export function drawPins({
	canvas,
	pins,
	xRange,
	yRange,
	lineColor,
	plotBg,
	...box
}) {
	/** @type {Record<PinId, number | null>} */
	const out = { a: null, b: null };
	const ctx = canvas?.getContext("2d");
	if (!canvas || !ctx) return out;
	const dpr = window.devicePixelRatio || 1;
	ctx.clearRect(0, 0, canvas.width, canvas.height);
	ctx.save();
	ctx.scale(dpr, dpr);
	for (const id of /** @type {const} */ (["a", "b"])) {
		const pin = pins[id];
		if (!pin) continue;
		const sx = pinScreenX(pin, xRange, box);
		out[id] = sx;
		if (sx !== null) {
			ctx.strokeStyle = lineColor;
			ctx.lineWidth = 1;
			ctx.setLineDash([]);
			ctx.beginPath();
			ctx.moveTo(Math.round(sx) + 0.5, box.padding.top);
			ctx.lineTo(Math.round(sx) + 0.5, box.height - box.padding.bottom);
			ctx.stroke();
		}
		for (const p of pin.points) {
			const xa = xRange(p.xAxisId);
			const ya = yRange(p.yAxisId);
			if (!xa || !ya) continue;
			const px = screenXOf(p.x, xa, box);
			const py = screenYOf(p.y, ya, box);
			if (!inPlotX(px, box) || !inPlotY(py, box)) continue;
			ctx.beginPath();
			ctx.arc(px, py, MARKER_RADIUS, 0, Math.PI * 2);
			ctx.fillStyle = p.color;
			ctx.fill();
			ctx.strokeStyle = plotBg;
			ctx.lineWidth = 2;
			ctx.stroke();
		}
	}
	ctx.restore();
	return out;
}

// The plot area: its size, and the layout and data everything on it shares.

import { chartLayout } from "../chart/chartLayout.js";
import {
	buildSeriesMetadata,
	buildXAxisNames,
} from "../chart/crosshair/index.js";
import { createStore } from "../store/createStore.js";
import { graphStore } from "../store/graphStore.js";
import { el } from "./dom.js";
import { memo } from "./view.js";
import "./chart.css";

/** @typedef {{ x: number, y: number }} Point */

export const plot = el("main", { class: "plot-area" });

/** In CSS pixels, and once measured with the exact size in device pixels: it
 * can differ from the product by a pixel. */
export const plotSize = createStore(() => ({
	width: 800,
	height: 600,
	dpr: devicePixelRatio,
	pixelWidth: /** @type {number | undefined} */ (undefined),
	pixelHeight: /** @type {number | undefined} */ (undefined),
}));

// Both, as either can change alone: the device pixels on another screen, the
// CSS pixels when the page is zoomed and the plot fills the window.
for (const box of /** @type {const} */ ([
	"content-box",
	"device-pixel-content-box",
])) {
	new ResizeObserver(([{ contentRect, devicePixelContentBoxSize }]) => {
		const { width, height } = contentRect;
		const [{ inlineSize, blockSize }] = devicePixelContentBoxSize;
		plotSize.setState({
			width,
			height,
			dpr: devicePixelRatio,
			pixelWidth: inlineSize,
			pixelHeight: blockSize,
		});
	}).observe(plot, { box });
}

const layoutOf = memo(chartLayout);

export function plotLayout() {
	const { series, datasets, xAxes, yAxes } = graphStore.getState();
	const { width, height } = plotSize.getState();
	return layoutOf(series, datasets, xAxes, yAxes, width, height);
}

const metadataOf = memo(buildSeriesMetadata);
const xAxisNamesOf = memo(buildXAxisNames);

/** The visible series with their columns and axes. */
export function plotData() {
	const { series, datasets, xAxes, yAxes } = graphStore.getState();
	return {
		metadata: metadataOf(series, datasets, xAxes, yAxes),
		xAxisNames: xAxisNamesOf(datasets),
	};
}

/**
 * Where on the page's plot area an event happened.
 * @param {MouseEvent} event
 * @returns {Point}
 */
export function pointIn({ clientX, clientY }) {
	const { left, top } = plot.getBoundingClientRect();
	return { x: clientX - left, y: clientY - top };
}

/**
 * The point as a share of the drawing area, from its lower left corner.
 * Beyond the edges it is below 0 or above 1.
 * @param {Point} point
 */
export function shareOf({ x, y }) {
	const { padding, chartWidth, chartHeight } = plotLayout();
	return {
		x: (x - padding.left) / chartWidth,
		y: 1 - (y - padding.top) / chartHeight,
	};
}

/** @param {Point} point */
export function insideAxes(point) {
	const { x, y } = shareOf(point);
	return x >= 0 && x <= 1 && y >= 0 && y <= 1;
}

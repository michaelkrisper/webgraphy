/// <reference lib="webworker" />

/*
 * Draws the plot, off the page's thread. The page describes the scene (size,
 * theme, axes) and the series when they change; a frame is then only the
 * ranges of the axes. Whatever arrives between two frames is drawn once.
 */

import { GlRenderer } from "../chart/glRenderer.js";
import { buildScene } from "../chart/scene.js";
import { setDisplayLocale } from "../utils/displayFormat.js";
import { textMeasure } from "../utils/measureText.js";

/** @import { RenderFailure, RenderSeries } from "../chart/glRenderer.js" */
/** @import { AxisRange, SceneContext } from "../chart/scene.js" */

/**
 * @typedef {object} Frame
 * @property {AxisRange[]} xRanges
 * @property {AxisRange[]} yRanges
 * @property {boolean} moving
 * @property {string | null} highlight
 */

/**
 * A series whose columns are numbers. Each column is sent once and kept until
 * no series mentions it any more.
 * @typedef {Omit<RenderSeries, "x" | "y"> & { x: number, y: number }} SentSeries
 */

/**
 * @typedef {(
 *   | { type: "init", canvas: OffscreenCanvas, locale: string }
 *   | { type: "scene", context: SceneContext }
 *   | { type: "series", series: SentSeries[], columns: Map<number, Float32Array> }
 *   | { type: "frame", frame: Frame }
 *   | { type: "simulateContextLoss", restore: boolean }
 * )} RenderRequest
 */

/** @type {OffscreenCanvas} */
let canvas;
/** Null as long as nothing can be drawn. @type {GlRenderer | null} */
let renderer = null;
/** @type {Map<number, Float32Array>} */
const columns = new Map();
/** @type {RenderSeries[]} */
let series = [];
/** @type {SceneContext | undefined} */
let context;
/** @type {Frame | undefined} */
let frame;

function start() {
	renderer = GlRenderer.create(canvas, (/** @type {RenderFailure} */ failure) =>
		self.postMessage(failure),
	);
	renderer?.setSeries(series);
	schedule();
}

/**
 * On a cold start the browser may not run an animation frame here for a long
 * time, so a timer stands in for it.
 */
const FRAME_FALLBACK_MS = 100;
let animationFrame = 0;
let timer = 0;

function schedule() {
	if (timer) return;
	animationFrame = requestAnimationFrame(draw);
	timer = setTimeout(draw, FRAME_FALLBACK_MS);
}

function draw() {
	cancelAnimationFrame(animationFrame);
	clearTimeout(timer);
	timer = 0;
	if (!renderer || !context || !frame) return;
	const { xRanges, yRanges, moving, highlight } = frame;
	const measure = textMeasure(context.theme.fontFamily);
	const scene = buildScene(context, xRanges, yRanges, measure);
	renderer.draw(context, scene, xRanges, yRanges, moving, highlight);
}

/** @type {WEBGL_lose_context | null | undefined} */
let contextLoss;

self.onmessage = (/** @type {MessageEvent<RenderRequest>} */ { data }) => {
	switch (data.type) {
		case "init":
			setDisplayLocale(data.locale);
			canvas = data.canvas;
			canvas.addEventListener("webglcontextlost", (event) => {
				// Otherwise the browser would not restore it.
				event.preventDefault();
				renderer = null;
			});
			canvas.addEventListener("webglcontextrestored", start);
			start();
			return;
		case "scene":
			context = data.context;
			// Setting the size clears the canvas.
			if (canvas.width !== context.pixelWidth) canvas.width = context.pixelWidth;
			if (canvas.height !== context.pixelHeight)
				canvas.height = context.pixelHeight;
			break;
		case "series": {
			for (const [id, column] of data.columns) columns.set(id, column);
			const used = new Set(data.series.flatMap(({ x, y }) => [x, y]));
			for (const id of columns.keys()) if (!used.has(id)) columns.delete(id);
			/** @param {number} id */
			const column = (id) => /** @type {Float32Array} */ (columns.get(id));
			series = data.series.map((s) => ({
				...s,
				x: column(s.x),
				y: column(s.y),
			}));
			renderer?.setSeries(series);
			break;
		}
		case "frame":
			frame = data.frame;
			break;
		case "simulateContextLoss":
			// While it is lost the browser does not give the extension.
			contextLoss ??= canvas
				.getContext("webgl2")
				?.getExtension("WEBGL_lose_context");
			if (data.restore) contextLoss?.restoreContext();
			else contextLoss?.loseContext();
			return;
	}
	schedule();
};

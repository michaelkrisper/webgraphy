/// <reference lib="webworker" />

/**
 * Render worker: owns the WebGL2 context of the plot canvas and draws it off
 * the main thread (M4 decimation, buffer uploads, series, grid, labels).
 *
 * The host describes the scene (size, theme, axes) and the series when they
 * change; a frame then is only the current axis ranges. Column data arrives
 * once per array (`xColId`/`yColId`) and is kept here until a series message
 * no longer refers to it; the host mirrors that, so both agree on what has to
 * be sent again.
 *
 * Whatever arrives between two frames is drawn once, in its latest state.
 *
 * On WebGL context loss drawing stops; on restore the core is rebuilt from its
 * last inputs, including the columns still held here, and drawn again.
 *
 * The only message back is a `failure` when the core cannot be built (no
 * WebGL2, shaders rejected), so the host can explain the blank plot.
 */

import { sizeCanvasToViewport } from "../chart/canvasSize.js";
import { watchContextLoss } from "../chart/contextLoss.js";
import {
	buildFrameScene,
	createFrameSceneCaches,
} from "../chart/frameScene.js";
/** @import { SceneContext } from "../chart/frameScene.js" */
/** @import { RenderFailure } from "../chart/renderFailure.js" */
import { RendererCore } from "../chart/rendererCore.js";
/**
 * @import {
 *   RenderAxis,
 *   RendererSeriesInput,
 * } from "../chart/rendererCore.js"
 */
import { hexToRgba } from "../utils/colors.js";
import { setDisplayLocale } from "../utils/displayFormat.js";

/**
 * @typedef {object} WorkerSeriesMsgOwn
 * @property {number} xColId
 * @property {number} yColId
 * @property {Float32Array} [xData] Present only when the worker does not hold this column yet.
 * @property {Float32Array} [yData]
 */

/**
 * @typedef {Omit<RendererSeriesInput, "xData" | "yData"> & WorkerSeriesMsgOwn} WorkerSeriesMsg
 */

/**
 * @typedef {object} FrameMsg
 * @property {"frame"} t
 * @property {RenderAxis[]} xAxes
 * @property {RenderAxis[]} yAxes
 * @property {boolean} interacting
 * @property {string | null} highlight
 */

/**
 * @typedef {(
 *   | { t: "init"; canvas: OffscreenCanvas; locale: string }
 *   | { t: "scene"; ctx: SceneContext }
 *   | { t: "series"; list: WorkerSeriesMsg[] }
 *   | FrameMsg
 *   | { t: "simulateContextLoss"; restore: boolean }
 * )} RenderWorkerRequest
 */

/**
 * @typedef {object} RenderWorkerResponse
 * @property {"failure"} t
 * @property {RenderFailure} reason
 */

/**
 * @param {RenderFailure} reason
 * @returns {void}
 */
function reportFailure(reason) {
	/** @type {RenderWorkerResponse} */
	const msg = { t: "failure", reason };
	self.postMessage(msg);
}

/** @type {OffscreenCanvas | null} */
let canvas = null;
/** @type {RendererCore | null} */
let core = null;
/** @type {Map<number, Float32Array>} */
const columns = new Map();
// While lost, `core` keeps receiving inputs so it can be restored from them.
let contextLost = false;
/** @type {(() => void) | null} */
let unwatchContext = null;
/** @type {WEBGL_lose_context | null} */
let loseContextExt = null;
/** @type {SceneContext | null} */
let scene = null;
const sceneCaches = createFrameSceneCaches();
/** @type {FrameMsg | null} */
let frame = null;

/**
 * A worker rAF is not guaranteed to arrive: before the OffscreenCanvas has a
 * compositor frame sink (a cold GPU process on first load) one can stay
 * pending indefinitely, which would block every later draw. So each draw is
 * armed with both rAF and a timeout; whichever fires first cancels the other.
 */
const FRAME_FALLBACK_MS = 100;
let raf = 0;
/** @type {ReturnType<typeof setTimeout> | undefined} */
let timer;

/** @returns {void} */
function scheduleDraw() {
	if (timer !== undefined || !scene || !frame || contextLost) return;
	raf = requestAnimationFrame(draw);
	timer = setTimeout(draw, FRAME_FALLBACK_MS);
}

/** @returns {void} */
function draw() {
	cancelAnimationFrame(raf);
	clearTimeout(timer);
	// First, so a draw that throws does not block the next one.
	timer = undefined;
	if (!core || !scene || !frame || contextLost) return;
	const { xAxes, yAxes, interacting, highlight } = frame;
	const { overlay, labels } = buildFrameScene(scene, xAxes, yAxes, sceneCaches);
	core.setOverlay(overlay.packed, overlay.packedLen, overlay.groups);
	core.setLabels(labels);
	core.setInteracting(interacting);
	core.setHighlight(highlight);
	core.drawFrame(xAxes, yAxes);
}

/**
 * @param {OffscreenCanvas} target
 * @returns {void}
 */
function init(target) {
	unwatchContext?.();
	canvas = target;
	contextLost = false;
	loseContextExt = null;
	scene = null;
	frame = null;
	unwatchContext = watchContextLoss(target, {
		lost: () => {
			contextLost = true;
		},
		restored: () => {
			contextLost = false;
			if (core) core = RendererCore.restore(target, core, reportFailure);
			scheduleDraw();
		},
	});
	core = RendererCore.create(target, reportFailure);
}

/**
 * @param {WorkerSeriesMsg[]} list
 * @returns {void}
 */
function applySeries(list) {
	/** @type {RendererSeriesInput[]} */
	const resolved = [];
	/** @type {Set<number>} */
	const keep = new Set();
	for (const { xColId, yColId, xData, yData, ...series } of list) {
		if (xData) columns.set(xColId, xData);
		if (yData) columns.set(yColId, yData);
		keep.add(xColId).add(yColId);
		const x = columns.get(xColId);
		const y = columns.get(yColId);
		if (x && y) resolved.push({ ...series, xData: x, yData: y });
	}
	for (const id of columns.keys()) if (!keep.has(id)) columns.delete(id);
	// Also frees the GPU buffers of the columns dropped above.
	core?.setSeries(resolved);
}

self.onmessage = (
	/** @type {MessageEvent<RenderWorkerRequest>} */ { data: msg },
) => {
	switch (msg.t) {
		case "init":
			setDisplayLocale(msg.locale);
			init(msg.canvas);
			return;
		case "scene":
			scene = msg.ctx;
			if (canvas) sizeCanvasToViewport(canvas, scene);
			core?.setViewport(scene);
			core?.setPlotBg(hexToRgba(scene.plotBg));
			break;
		case "series":
			applySeries(msg.list);
			break;
		case "frame":
			frame = msg;
			break;
		case "simulateContextLoss":
			// getExtension returns null while lost, so keep the one used to
			// lose the context for restoring it.
			loseContextExt ??=
				canvas?.getContext("webgl2")?.getExtension("WEBGL_lose_context") ?? null;
			if (msg.restore) loseContextExt?.restoreContext();
			else loseContextExt?.loseContext();
			return;
	}
	scheduleDraw();
};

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

import { sizeCanvasToViewport } from "../chart/canvasSize";
import { watchContextLoss } from "../chart/contextLoss";
import {
	buildFrameScene,
	createFrameSceneCaches,
	type SceneContext,
} from "../chart/frameScene";
import type { RenderFailure } from "../chart/renderFailure";
import {
	type RenderAxis,
	RendererCore,
	type RendererSeriesInput,
} from "../chart/rendererCore";
import { hexToRgba } from "../utils/colors";
import { setDisplayLocale } from "../utils/displayFormat";

export interface WorkerSeriesMsg
	extends Omit<RendererSeriesInput, "xData" | "yData"> {
	xColId: number;
	yColId: number;
	/** Present only when the worker does not hold this column yet. */
	xData?: Float32Array;
	yData?: Float32Array;
}

export interface FrameMsg {
	t: "frame";
	xAxes: RenderAxis[];
	yAxes: RenderAxis[];
	interacting: boolean;
	highlight: string | null;
}

export type RenderWorkerRequest =
	| {
			t: "init";
			canvas: OffscreenCanvas;
			/** The host's display locale, so labels match the page. */
			locale: string;
	  }
	| { t: "scene"; ctx: SceneContext }
	| { t: "series"; list: WorkerSeriesMsg[] }
	| FrameMsg
	/**
	 * Test hook (e2e): drive WEBGL_lose_context from in here, the only place
	 * holding the context. The host never sends it.
	 */
	| { t: "simulateContextLoss"; restore: boolean };

export type RenderWorkerResponse = { t: "failure"; reason: RenderFailure };

function reportFailure(reason: RenderFailure): void {
	const msg: RenderWorkerResponse = { t: "failure", reason };
	self.postMessage(msg);
}

let canvas: OffscreenCanvas | null = null;
let core: RendererCore | null = null;
const columns = new Map<number, Float32Array>();
// While lost, `core` keeps receiving inputs so it can be restored from them.
let contextLost = false;
let unwatchContext: (() => void) | null = null;
let loseContextExt: WEBGL_lose_context | null = null;
let scene: SceneContext | null = null;
const sceneCaches = createFrameSceneCaches();
let frame: FrameMsg | null = null;

/**
 * A worker rAF is not guaranteed to arrive: before the OffscreenCanvas has a
 * compositor frame sink (a cold GPU process on first load) one can stay
 * pending indefinitely, which would block every later draw. So each draw is
 * armed with both rAF and a timeout; whichever fires first cancels the other.
 */
const FRAME_FALLBACK_MS = 100;
let raf = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

function scheduleDraw(): void {
	if (timer !== undefined || !scene || !frame || contextLost) return;
	raf = requestAnimationFrame(draw);
	timer = setTimeout(draw, FRAME_FALLBACK_MS);
}

function draw(): void {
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

function init(target: OffscreenCanvas): void {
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

function applySeries(list: WorkerSeriesMsg[]): void {
	const resolved: RendererSeriesInput[] = [];
	const keep = new Set<number>();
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

self.onmessage = ({ data: msg }: MessageEvent<RenderWorkerRequest>) => {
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

// @vitest-environment jsdom
/**
 * Drives the render worker's message handler directly: importing the module
 * registers `self.onmessage` (self === window under jsdom), and each test
 * feeds it protocol messages with a mocked WebGL2 OffscreenCanvas.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	makeCanvasMock,
	makeGl2Mock,
	makeLoseContextExt,
	setGlLost,
} from "../../chart/__tests__/glMock";
import type { SceneContext } from "../../chart/frameScene";
import { formatAxisLabel } from "../../utils/axisCalculations";
import { displayLocale, setDisplayLocale } from "../../utils/displayFormat";
import type { RenderWorkerRequest } from "../render.worker";
import "../render.worker";

function send(data: RenderWorkerRequest) {
	const handler = window.onmessage as unknown as (ev: MessageEvent) => void;
	expect(typeof handler).toBe("function");
	handler(new MessageEvent("message", { data }));
}

function nextFrame(): Promise<void> {
	return new Promise((resolve) => {
		requestAnimationFrame(() => resolve());
	});
}

const scene: SceneContext = {
	width: 200,
	height: 100,
	padding: { top: 10, right: 10, bottom: 10, left: 10 },
	dpr: 1,
	axisLayout: { "axis-1": { total: 40, label: 30 } },
	xAxesMetrics: [
		{
			id: "axis-1",
			height: 50,
			labelBottom: 10,
			secLabelBottom: 25,
			titleBottom: 40,
			cumulativeOffset: 0,
		},
	],
	leftOffsets: {},
	rightOffsets: {},
	axisColor: "#3a3a35",
	zeroLineColor: "#a09c93",
	gridColor: "#ececea",
	plotBg: "#ffffff",
	labelColor: "#6b6760",
	secLabelBg: "rgba(255,255,255,0.93)",
	fontFamily: "sans-serif",
	seriesByXAxisId: {},
	seriesByYAxisId: {
		"axis-1": [{ name: "Temp", yColumn: "t", lineColor: "#4589ff" }],
	},
	xAxesMeta: [
		{
			id: "axis-1",
			name: "",
			showGrid: true,
			xMode: "numeric",
			columnNames: ["Time"],
		},
	],
	yAxesMeta: [
		{
			id: "axis-1",
			name: "Axis 1",
			color: "#475569",
			position: "left",
			showGrid: true,
		},
	],
};

const axes = [{ id: "axis-1", min: 0, max: 10 }];
const frame = {
	t: "frame",
	xAxes: axes,
	yAxes: axes,
	interacting: false,
	highlight: null,
} as const;

/** Hands the canvas over as the page does. */
const init = (canvas: unknown, locale = "en-US") =>
	send({ t: "init", canvas: canvas as OffscreenCanvas, locale });

function initWorker() {
	const gl = makeGl2Mock();
	const canvas = makeCanvasMock(gl);
	init(canvas);
	// Start every test from an empty series/column state.
	send({ t: "scene", ctx: scene });
	send({ t: "series", list: [] });
	return { gl, canvas };
}

function seriesMsg(
	xColId: number,
	yColId: number,
	withData: boolean,
	overrides: Record<string, unknown> = {},
) {
	return {
		id: "s1",
		xAxisId: "axis-1",
		yAxisId: "axis-1",
		hidden: false,
		xColId,
		yColId,
		xData: withData
			? new Float32Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])
			: undefined,
		yData: withData
			? new Float32Array([0, 1, 0, 1, 0, 1, 0, 1, 0, 1])
			: undefined,
		xRef: 0,
		yRef: 0,
		lineColorRgba: [1, 0, 0],
		pointColorRgba: [0, 1, 0],
		lineStyle: "solid" as const,
		pointStyle: "none" as const,
		lineWidth: 1,
		...overrides,
	};
}

describe("render.worker", () => {
	beforeEach(() => {
		vi.restoreAllMocks();
	});

	it("formats labels in the locale the host sends with init", () => {
		const gl = makeGl2Mock();
		try {
			init(makeCanvasMock(gl), "de-DE");
			expect(displayLocale()).toBe("de-DE");
			expect(formatAxisLabel(1.5, 1)).toBe("1,5");
		} finally {
			setDisplayLocale("en-US");
		}
	});

	it("initializes, sizes the canvas, and draws a coalesced frame", async () => {
		const { gl, canvas } = initWorker();
		expect(canvas.width).toBe(200);
		expect(canvas.height).toBe(100);

		send({ t: "series", list: [seriesMsg(101, 102, true)] });
		send(frame);
		// A second frame before the rAF tick must coalesce into one draw.
		send(frame);
		await nextFrame();

		expect(gl.clear).toHaveBeenCalledTimes(1);
		expect(gl.drawArraysInstanced).toHaveBeenCalledWith(gl.TRIANGLES, 0, 6, 9);
	});

	it("caches columns by id and redraws series sent without payload", async () => {
		const { gl } = initWorker();
		send({ t: "series", list: [seriesMsg(201, 202, true)] });
		send(frame);
		await nextFrame();
		gl.drawArraysInstanced.mockClear();

		// Same columns referenced by id only.
		send({ t: "series", list: [seriesMsg(201, 202, false)] });
		send(frame);
		await nextFrame();
		expect(gl.drawArraysInstanced).toHaveBeenCalledWith(gl.TRIANGLES, 0, 6, 9);
	});

	it("prunes columns no longer referenced and skips unresolvable series", async () => {
		const { gl } = initWorker();
		send({ t: "series", list: [seriesMsg(301, 302, true)] });
		// Empty series message prunes the cached columns...
		send({ t: "series", list: [] });
		// ...so an id-only reference cannot be resolved and is skipped.
		send({ t: "series", list: [seriesMsg(301, 302, false)] });
		send(frame);
		await nextFrame();

		expect(gl.clear).toHaveBeenCalled();
		expect(gl.drawArraysInstanced).not.toHaveBeenCalled();
	});

	it("resizes and redraws when the scene changes", async () => {
		const { gl, canvas } = initWorker();
		send(frame);
		await nextFrame();
		gl.clear.mockClear();

		send({ t: "scene", ctx: { ...scene, width: 400, dpr: 2 } });
		expect(canvas.width).toBe(800);
		expect(canvas.height).toBe(200);
		await nextFrame();
		expect(gl.clear).toHaveBeenCalledTimes(1);
	});

	it("tells the host when there is no WebGL2 context", () => {
		const post = vi
			.spyOn(window, "postMessage")
			.mockImplementation(() => undefined);
		init(makeCanvasMock(null));
		expect(post).toHaveBeenCalledExactlyOnceWith({
			t: "failure",
			reason: "no-webgl2",
		});
		// Later messages are harmless without a core.
		send({ t: "series", list: [seriesMsg(1, 2, true)] });
		send(frame);
	});

	it("tells the host when the shaders do not compile", () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const post = vi
			.spyOn(window, "postMessage")
			.mockImplementation(() => undefined);
		const gl = makeGl2Mock();
		gl.getShaderParameter.mockReturnValue(false);
		init(makeCanvasMock(gl));
		expect(post).toHaveBeenCalledWith({ t: "failure", reason: "shader" });
	});

	it("sizes canvas and GL viewport from an exact device-pixel size", async () => {
		const { gl, canvas } = initWorker();
		send({
			t: "scene",
			ctx: { ...scene, dpr: 1.25, pixelWidth: 251, pixelHeight: 124 },
		});
		send(frame);
		await nextFrame();
		expect([canvas.width, canvas.height]).toEqual([251, 124]);
		expect(gl.viewport).toHaveBeenCalledWith(0, 0, 251, 124);
	});

	it("pauses on context loss and redraws mirrored columns on restore", async () => {
		const { gl, canvas } = initWorker();
		const ext = makeLoseContextExt(canvas);
		gl.getExtension.mockImplementation((() => ext) as never);
		send({ t: "series", list: [seriesMsg(501, 502, true)] });
		send(frame);
		await nextFrame();

		send({ t: "simulateContextLoss", restore: false });
		expect(ext.loseContext).toHaveBeenCalled();
		vi.clearAllMocks();

		// Updates keep arriving while lost — by column id only, as the host
		// already sent the data — but nothing is drawn.
		send({ t: "series", list: [seriesMsg(501, 502, false)] });
		send(frame);
		await nextFrame();
		expect(gl.clear).not.toHaveBeenCalled();

		send({ t: "simulateContextLoss", restore: true });
		expect(ext.restoreContext).toHaveBeenCalled();
		await nextFrame();
		expect(gl.createProgram).toHaveBeenCalledTimes(3);
		// The worker's mirrored columns are uploaded into the new context.
		const reuploads = gl.bufferData.mock.calls.filter(
			(c) => c[1] instanceof Float32Array && c[2] === gl.STATIC_DRAW,
		);
		expect(reuploads).toHaveLength(2);
		expect(gl.drawArraysInstanced).toHaveBeenCalledWith(gl.TRIANGLES, 0, 6, 9);
	});

	it("waits for a restore when the context is lost at init", async () => {
		const post = vi
			.spyOn(window, "postMessage")
			.mockImplementation(() => undefined);
		const gl = makeGl2Mock();
		setGlLost(gl, true);
		const canvas = makeCanvasMock(gl);
		init(canvas);
		canvas.dispatchEvent(new Event("webglcontextlost", { cancelable: true }));
		// No "shader" failure notice: the shaders are fine, the GPU is away.
		expect(post).not.toHaveBeenCalled();
		send({ t: "scene", ctx: scene });
		send({ t: "series", list: [seriesMsg(601, 602, true)] });
		send(frame);
		await nextFrame();
		expect(gl.clear).not.toHaveBeenCalled();

		setGlLost(gl, false);
		canvas.dispatchEvent(new Event("webglcontextrestored"));
		await nextFrame();
		expect(gl.drawArraysInstanced).toHaveBeenCalledWith(gl.TRIANGLES, 0, 6, 9);
	});

	describe("draw scheduling", () => {
		/** Fake timeouts plus a hand-driven rAF; returns its pending callbacks. */
		function manualFrames() {
			vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
			const pending: FrameRequestCallback[] = [];
			let id = 0;
			vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((cb) => {
				pending.push(cb);
				return ++id;
			});
			const cancel = vi
				.spyOn(globalThis, "cancelAnimationFrame")
				.mockImplementation(() => {});
			return { pending, cancel };
		}

		afterEach(() => {
			vi.useRealTimers();
			vi.restoreAllMocks();
		});

		it("draws even when the worker's animation frame never arrives", async () => {
			const { gl } = initWorker();
			// Let a tick still armed by an earlier test run on real time first.
			await nextFrame();
			// Cold start: no frame sink yet, so the worker's rAF stays pending.
			manualFrames();
			send(frame);
			vi.advanceTimersByTime(100);
			expect(gl.clear).toHaveBeenCalledTimes(1);
			// Not a one-off: the next frame is not stuck behind the lost rAF.
			send(frame);
			vi.advanceTimersByTime(100);
			expect(gl.clear).toHaveBeenCalledTimes(2);
		});

		it("draws once per tick, then leaves nothing scheduled", async () => {
			const { gl } = initWorker();
			await nextFrame();
			const { pending, cancel } = manualFrames();
			send(frame);
			pending.shift()?.(0);
			expect(gl.clear).toHaveBeenCalledTimes(1);
			// The frame cancelled its fallback timeout...
			vi.advanceTimersByTime(500);
			expect(gl.clear).toHaveBeenCalledTimes(1);

			// ...and a timeout cancels its frame.
			send(frame);
			vi.advanceTimersByTime(100);
			expect(gl.clear).toHaveBeenCalledTimes(2);
			expect(cancel).toHaveBeenCalledWith(2);
			expect(vi.getTimerCount()).toBe(0);
		});
	});
});

describe("scene", () => {
	it("draws axes and grid for the ranges of the frame", async () => {
		const { gl } = initWorker();
		send({
			...frame,
			// An axis the scene does not know is left out.
			xAxes: [...axes, { id: "axis-2", min: 0, max: 99 }],
		});
		await nextFrame();
		expect(gl.drawArrays).toHaveBeenCalledWith(
			gl.LINES,
			expect.any(Number),
			expect.any(Number),
		);
	});

	it("draws nothing before it knows the scene", async () => {
		const gl = makeGl2Mock();
		init(makeCanvasMock(gl));
		send(frame);
		await nextFrame();
		expect(gl.clear).not.toHaveBeenCalled();
	});
});

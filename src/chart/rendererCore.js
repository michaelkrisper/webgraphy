/**
 * Framework-free WebGL2 renderer core.
 *
 * Owns the GL context, both shader programs, and every per-frame cache
 * (column buffers, M4 decimation entries, segment/monotonicity analysis,
 * dashed-line instance buffers, adaptive pixel budget). It has no DOM
 * dependency: the render worker sizes the `OffscreenCanvas` and feeds it
 * plain data (rgba arrays, slim axis objects, resolved column arrays).
 *
 * Two programs:
 * - "main": point markers (gl.POINTS + SDF sprites) and screen-space overlay
 *   geometry (background quad, 1px grid/spines via native LINES, arrow
 *   triangles).
 * - "line": instanced triangle-capsule series lines (see drawSeries.js).
 */

import { DEFAULT_X_AXIS_ID, getAxisById } from "../utils/axisId.js";
/** @import { AxisScale } from "../utils/axisScale.js" */
import { cssToRgbaWithAlpha } from "../utils/colors.js";
import { logger } from "../utils/logger.js";
import { releaseDecimSlot } from "./decimationCache.js";
/** @import { DecimCache } from "./decimationCache.js" */
import { drawOverlay } from "./drawOverlay.js";
/** @import { OverlayState } from "./drawOverlay.js" */
/** @import { RenderFailureListener } from "./renderFailure.js" */
import { drawSeriesLines, drawSeriesPoints } from "./drawSeries.js";
/** @import { SegParams, SeriesDrawBundle } from "./drawSeries.js" */
import { GlLabelAtlas } from "./labelAtlas.js";
/** @import { LabelRun } from "./labelAtlas.js" */
import { LabelCuller } from "./labelCollision.js";
import {
	MAIN_VERTEX_SHADER,
	MAIN_FRAGMENT_SHADER,
	LINE_VERTEX_SHADER,
	LINE_FRAGMENT_SHADER,
	LABEL_VERTEX_SHADER,
	LABEL_FRAGMENT_SHADER,
} from "./rendererShaders.js";

import { GLStateCache } from "./GLStateCache.js";
/** @import { LineProgramLocations, WebGLLocations } from "./GLStateCache.js" */
import {
	computeDataSlice,
	computeDrawRanges,
	getOrComputeMonotonicity,
	getOrComputeSegments,
} from "./seriesPrep.js";
/** @import { SegmentCache } from "./seriesPrep.js" */

/**
 * @typedef {object} RenderLabelSegment
 * @property {string} text
 * @property {string} color
 */

/**
 * One axis label for the renderer's atlas-based label pass, CSS px anchor.
 * @typedef {object} RenderLabel
 * @property {string} text
 * @property {string} color
 * @property {string} font
 * @property {number} x
 * @property {number} y
 * @property {"left" | "center" | "right"} align
 * @property {"alphabetic" | "middle"} baseline
 * @property {number} [rot] Quarter-turn rotation around the anchor: -1 = -90°, 1 = +90°.
 * @property {RenderLabelSegment[]} [segments] Multi-color composite (y titles); replaces text/color when present.
 * @property {string} [bg] Secondary-label chrome: background quad behind the text.
 * @property {{ x: number; color: string }} [tick] Secondary-label chrome: 2px separator stroke at this x.
 * @property {string} [cullGroup] Labels sharing a group are culled against each other (labelCollision.js).
 */

/**
 * Slim axis shape the renderer needs per frame (id + visible range).
 * @typedef {object} RenderAxis
 * @property {string} id
 * @property {number} min
 * @property {number} max
 * @property {AxisScale} [scale] Absent = linear. On "log", min/max are positive data values.
 */

/**
 * @typedef {object} RendererViewport
 * @property {number} width
 * @property {number} height
 * @property {{ top: number; right: number; bottom: number; left: number }} padding
 * @property {number} dpr
 * @property {number} [pixelWidth] Exact drawing-buffer size in device pixels when the host measured it
 *   (ResizeObserver device-pixel-content-box); otherwise round(css * dpr),
 *   which can be a pixel off at fractional scaling.
 * @property {number} [pixelHeight]
 */

/**
 * One drawable series with columns and styling fully resolved by the host
 * (colors as rgba arrays, preview overrides applied). Structured-clone-safe
 * except for the Float32Arrays, which the worker backend keys and caches.
 * @typedef {object} RendererSeriesInput
 * @property {string} id
 * @property {string} xAxisId
 * @property {string} yAxisId
 * @property {boolean} hidden
 * @property {Float32Array} xData
 * @property {Float32Array} yData
 * @property {number} xRef
 * @property {number} yRef
 * @property {number[]} lineColorRgba
 * @property {number[]} pointColorRgba
 * @property {"solid" | "dashed" | "dotted" | "none"} lineStyle
 * @property {"circle" | "square" | "cross" | "none"} pointStyle
 * @property {number} lineWidth CSS px.
 */

/**
 * @typedef {object} CompiledProgram
 * @property {WebGLProgram} program
 * @property {WebGLShader} vs
 * @property {WebGLShader} fs
 */

/**
 * @param {WebGL2RenderingContext} gl
 * @param {string} vsSource
 * @param {string} fsSource
 * @param {string} label
 * @returns {CompiledProgram | null}
 */
function compileProgram(gl, vsSource, fsSource, label) {
	const vs = gl.createShader(gl.VERTEX_SHADER);
	if (!vs) return null;
	gl.shaderSource(vs, vsSource);
	gl.compileShader(vs);
	if (!gl.getShaderParameter(vs, gl.COMPILE_STATUS)) {
		logger.error(`${label} VS Error:`, gl.getShaderInfoLog(vs));
		return null;
	}

	const fs = gl.createShader(gl.FRAGMENT_SHADER);
	if (!fs) return null;
	gl.shaderSource(fs, fsSource);
	gl.compileShader(fs);
	if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) {
		logger.error(`${label} FS Error:`, gl.getShaderInfoLog(fs));
		return null;
	}

	const program = gl.createProgram();
	if (!program) return null;
	gl.attachShader(program, vs);
	gl.attachShader(program, fs);
	gl.linkProgram(program);
	if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
		logger.error(`${label} Link Error:`, gl.getProgramInfoLog(program));
		return null;
	}
	return { program, vs, fs };
}

/**
 * @param {WebGL2RenderingContext} gl
 * @param {Float32Array} data
 * @param {WeakMap<Float32Array, WebGLBuffer>} columnBufferCache
 * @returns {WebGLBuffer | null}
 */
function getOrInitBuffer(gl, data, columnBufferCache) {
	let buffer = columnBufferCache.get(data);
	if (!buffer) {
		const b = gl.createBuffer();
		if (!b) return null;
		buffer = b;
		gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
		gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
		columnBufferCache.set(data, buffer);
	}
	return buffer;
}

/**
 * @typedef {object} LabelProgramLocations
 * @property {number} anchorLoc
 * @property {number} offLoc
 * @property {number} sizeLoc
 * @property {number} uvrectLoc
 * @property {number} rotLoc
 * @property {WebGLUniformLocation | null} resLoc
 */

/** Floats per label instance: anchor(2) off(2) size(2) uvrect(4) rot(1). */
const LABEL_INST_FLOATS = 11;
const LABEL_INST_STRIDE = LABEL_INST_FLOATS * 4;

/**
 * @typedef {object} CompiledPrograms
 * @property {CompiledProgram} main
 * @property {CompiledProgram} line
 * @property {CompiledProgram} label
 */

export class RendererCore {
	/** @private @readonly @type {WebGL2RenderingContext} */
	gl;
	// False for a core created while the context was lost: it has no programs
	// (so neither these GL fields), only collects inputs and draws nothing
	// until `restore` builds a real core from them.
	/** @private @readonly @type {boolean} */
	ready;
	/** @private @readonly @type {GLStateCache} */
	st;
	/** @private @type {CompiledProgram} */
	main;
	/** @private @type {CompiledProgram} */
	line;
	/** @private @type {CompiledProgram} */
	label;
	/** @private @type {LabelProgramLocations} */
	labelLocs;
	/** @private @type {GlLabelAtlas | null} */
	labelAtlas = null;
	/** @private @type {RenderLabel[]} */
	labels = [];
	/** @private */
	labelInstScratch = new Float32Array(0);
	// Reused single-run list so plain labels don't allocate per frame.
	/** @private @type {LabelRun[]} */
	singleRun = [{ text: "", color: "" }];
	/** @private @readonly */
	labelCuller = new LabelCuller();
	/** @private @type {OverlayState} */
	labelChrome = {
		packed: new Float32Array(256),
		packedLen: 0,
		groups: [],
	};

	/** @private @type {RendererViewport} */
	viewport = {
		width: 0,
		height: 0,
		padding: { top: 0, right: 0, bottom: 0, left: 0 },
		dpr: 1,
	};
	/** @private @type {number[]} */
	plotBgRgba = [1, 1, 1];
	/** @private @type {RendererSeriesInput[]} */
	seriesList = [];
	/** @private @type {string | null} */
	highlightedSeriesId = null;
	/** @private */
	interacting = false;

	/** @private @type {OverlayState} */
	overlay = {
		packed: new Float32Array(0),
		packedLen: 0,
		groups: [],
	};

	// Fixed-purpose scratch buffers (overlay, label chrome, label instances).
	/** @private @type {Map<string, WebGLBuffer>} */
	buffers = new Map();
	// Dashed-line instance buffers and their validity params, per series id;
	// pruned in setSeries when the series goes away.
	/** @private @type {Map<string, WebGLBuffer>} */
	dashBuffers = new Map();
	/** @private @type {Map<string, SegParams>} */
	segParams = new Map();
	/** @private @type {SegmentCache} */
	segmentCache = new WeakMap();
	/** @private @type {WeakMap<Float32Array, boolean>} */
	monoCache = new WeakMap();
	// GPU buffers keyed by source Float32Array identity (raw column data).
	// Pan/zoom reuses these without re-uploading.
	/** @private @type {WeakMap<Float32Array, WebGLBuffer>} */
	columnBuffers = new WeakMap();
	/** @private @type {DecimCache} */
	decimCache = new WeakMap();
	/** @private */
	decimScratch = { x: new Float32Array(0), y: new Float32Array(0) };
	/** @private @type {DecimCache} */
	pointDecimCache = new WeakMap();
	/** @private */
	pointDecimScratch = {
		x: new Float32Array(0),
		y: new Float32Array(0),
	};
	/** @private @type {{ start: number; count: number }[]} */
	drawRangesScratch = [];
	// Columns and (y -> x) pairs of the current series list, so setSeries can
	// free the GPU buffers of whatever the next list drops.
	/** @private @type {Set<Float32Array>} */
	liveColumns = new Set();
	/** @private @type {Map<Float32Array, Set<Float32Array>>} */
	livePairs = new Map();

	/**
	 * @private
	 * @param {WebGL2RenderingContext} gl
	 * @param {CompiledPrograms | null} programs
	 */
	constructor(gl, programs) {
		this.gl = gl;
		this.ready = programs !== null;
		if (!programs) return;
		const { main, line, label } = programs;
		this.main = main;
		this.line = line;
		this.label = label;

		gl.enable(gl.BLEND);
		gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

		this.labelLocs = {
			anchorLoc: gl.getAttribLocation(label.program, "a_anchor"),
			offLoc: gl.getAttribLocation(label.program, "a_off"),
			sizeLoc: gl.getAttribLocation(label.program, "a_size"),
			uvrectLoc: gl.getAttribLocation(label.program, "a_uvrect"),
			rotLoc: gl.getAttribLocation(label.program, "a_rot"),
			resLoc: gl.getUniformLocation(label.program, "u_resolution"),
		};
		// The atlas sampler is bound to texture unit 0 once and never changes.
		gl.useProgram(label.program);
		gl.uniform1i(gl.getUniformLocation(label.program, "u_atlas"), 0);
		gl.useProgram(null);

		/** @type {WebGLLocations} */
		const locs = {
			xScaleOffLoc: gl.getUniformLocation(main.program, "u_x_scale_offset"),
			yScaleOffLoc: gl.getUniformLocation(main.program, "u_y_scale_offset"),
			padLoc: gl.getUniformLocation(main.program, "u_padding"),
			resLoc: gl.getUniformLocation(main.program, "u_resolution"),
			colorLoc: gl.getUniformLocation(main.program, "u_color"),
			styleLoc: gl.getUniformLocation(main.program, "u_style"),
			lineStyleLoc: gl.getUniformLocation(main.program, "u_line_style"),
			dprLoc: gl.getUniformLocation(main.program, "u_dpr"),
			sizeLoc: gl.getUniformLocation(main.program, "u_point_size"),
			screenSpaceLoc: gl.getUniformLocation(main.program, "u_is_screen_space"),
			logRefLoc: gl.getUniformLocation(main.program, "u_log_ref"),
			xLoc: gl.getAttribLocation(main.program, "a_x"),
			yLoc: gl.getAttribLocation(main.program, "a_y"),
			otherLoc: gl.getAttribLocation(main.program, "a_other"),
			tLoc: gl.getAttribLocation(main.program, "a_t"),
			distStartLoc: gl.getAttribLocation(main.program, "a_dist_start"),
		};
		/** @type {LineProgramLocations} */
		const lineLocs = {
			x0Loc: gl.getAttribLocation(line.program, "a_x0"),
			y0Loc: gl.getAttribLocation(line.program, "a_y0"),
			x1Loc: gl.getAttribLocation(line.program, "a_x1"),
			y1Loc: gl.getAttribLocation(line.program, "a_y1"),
			dist0Loc: gl.getAttribLocation(line.program, "a_dist0"),
			xScaleOffLoc: gl.getUniformLocation(line.program, "u_x_scale_offset"),
			yScaleOffLoc: gl.getUniformLocation(line.program, "u_y_scale_offset"),
			resLoc: gl.getUniformLocation(line.program, "u_resolution"),
			colorLoc: gl.getUniformLocation(line.program, "u_color"),
			widthLoc: gl.getUniformLocation(line.program, "u_width_px"),
			dashLoc: gl.getUniformLocation(line.program, "u_dash"),
			logRefLoc: gl.getUniformLocation(line.program, "u_log_ref"),
		};
		this.st = new GLStateCache(gl, locs);
		this.st.setPrograms(main.program, line.program, lineLocs);
		this.st.setLabelProgram(label.program);
	}

	/**
	 * Create a core on any canvas (DOM or Offscreen); null when WebGL2 or
	 * shader compilation is unavailable, with the reason given to `onFailure`.
	 * On a context that is lost it returns a core that draws nothing until it
	 * is restored, and reports nothing: the restore is still to come.
	 * @param {HTMLCanvasElement | OffscreenCanvas} canvas
	 * @param {RenderFailureListener} [onFailure]
	 * @returns {RendererCore | null}
	 */
	static create(canvas, onFailure) {
		const gl = /** @type {WebGL2RenderingContext | null} */ (
			canvas.getContext("webgl2", {
				antialias: true,
				alpha: false,
			})
		);
		if (!gl) {
			onFailure?.("no-webgl2");
			return null;
		}
		const main = compileProgram(
			gl,
			MAIN_VERTEX_SHADER,
			MAIN_FRAGMENT_SHADER,
			"main",
		);
		const line = compileProgram(
			gl,
			LINE_VERTEX_SHADER,
			LINE_FRAGMENT_SHADER,
			"line",
		);
		const label = compileProgram(
			gl,
			LABEL_VERTEX_SHADER,
			LABEL_FRAGMENT_SHADER,
			"label",
		);
		if (!main || !line || !label) {
			// Every compile fails on a lost context (lost already, or again
			// during a restore), which says nothing about the shaders. Keep a
			// core to collect inputs so the next restore can rebuild from it.
			if (gl.isContextLost()) return new RendererCore(gl, null);
			onFailure?.("shader");
			return null;
		}
		return new RendererCore(gl, { main, line, label });
	}

	/**
	 * Rebuild on a restored context of the same canvas. Programs, buffers,
	 * decimation caches, and the label atlas all start empty (the old ones
	 * died with the context); the host-supplied inputs carry over from
	 * `prev`, so the next drawFrame re-uploads and reproduces the last scene.
	 * Lost again meanwhile, the result just carries them on to the next one.
	 * @param {HTMLCanvasElement | OffscreenCanvas} canvas
	 * @param {RendererCore} prev
	 * @param {RenderFailureListener} [onFailure]
	 * @returns {RendererCore | null}
	 */
	static restore(canvas, prev, onFailure) {
		const core = RendererCore.create(canvas, onFailure);
		if (!core) return null;
		core.viewport = prev.viewport;
		core.plotBgRgba = prev.plotBgRgba;
		core.seriesList = prev.seriesList;
		core.overlay = prev.overlay;
		core.labels = prev.labels;
		core.highlightedSeriesId = prev.highlightedSeriesId;
		core.interacting = prev.interacting;
		return core;
	}

	/**
	 * @param {RendererViewport} viewport
	 * @returns {void}
	 */
	setViewport(viewport) {
		this.viewport = viewport;
	}

	/**
	 * @param {number[]} rgb
	 * @returns {void}
	 */
	setPlotBg(rgb) {
		this.plotBgRgba = rgb;
	}

	/**
	 * @param {RendererSeriesInput[]} list
	 * @returns {void}
	 */
	setSeries(list) {
		this.seriesList = list;
		this.releaseDropped(list);
	}

	/**
	 * Delete the GL buffers of columns, (y, x) pairs, and series that `list`
	 * no longer references: raw column uploads, every decimation level, and
	 * dashed-line instance buffers. The JS-side caches are WeakMaps, but GPU
	 * memory must not wait for the GC to finalize the handles.
	 * @private
	 * @param {RendererSeriesInput[]} list
	 * @returns {void}
	 */
	releaseDropped(list) {
		const { gl } = this;
		/** @type {Set<Float32Array>} */
		const columns = new Set();
		/** @type {Map<Float32Array, Set<Float32Array>>} */
		const pairs = new Map();
		/** @type {Set<string>} */
		const ids = new Set();
		for (const s of list) {
			columns.add(s.xData);
			columns.add(s.yData);
			let xs = pairs.get(s.yData);
			if (!xs) {
				xs = new Set();
				pairs.set(s.yData, xs);
			}
			xs.add(s.xData);
			ids.add(s.id);
		}
		for (const [yData, xs] of this.livePairs) {
			const keep = pairs.get(yData);
			for (const xData of xs) {
				if (keep?.has(xData)) continue;
				releaseDecimSlot(gl, this.decimCache, xData, yData);
				releaseDecimSlot(gl, this.pointDecimCache, xData, yData);
			}
		}
		for (const col of this.liveColumns) {
			if (columns.has(col)) continue;
			const buf = this.columnBuffers.get(col);
			if (!buf) continue;
			gl.deleteBuffer(buf);
			this.columnBuffers.delete(col);
		}
		for (const [id, buf] of this.dashBuffers) {
			if (ids.has(id)) continue;
			gl.deleteBuffer(buf);
			this.dashBuffers.delete(id);
			this.segParams.delete(id);
		}
		this.liveColumns = columns;
		this.livePairs = pairs;
	}

	/**
	 * @param {Float32Array} packed
	 * @param {number} packedLen
	 * @param {OverlayState["groups"]} groups
	 * @returns {void}
	 */
	setOverlay(packed, packedLen, groups) {
		this.overlay.packed = packed;
		this.overlay.packedLen = packedLen;
		this.overlay.groups = groups;
	}

	/**
	 * @param {boolean} interacting
	 * @returns {void}
	 */
	setInteracting(interacting) {
		this.interacting = interacting;
	}

	/**
	 * @param {RenderLabel[]} labels
	 * @returns {void}
	 */
	setLabels(labels) {
		this.labels = labels;
	}

	/**
	 * @param {string | null} id
	 * @returns {void}
	 */
	setHighlight(id) {
		this.highlightedSeriesId = id;
	}

	/**
	 * @param {RenderAxis[]} xAxes
	 * @param {RenderAxis[]} yAxes
	 * @returns {void}
	 */
	drawFrame(xAxes, yAxes) {
		if (!this.ready) return;
		const { gl, st } = this;
		const { width, height, padding, dpr } = this.viewport;

		const chartWidth = width - padding.left - padding.right;
		const chartHeight = height - padding.top - padding.bottom;
		if (chartWidth <= 0 || chartHeight <= 0) return;

		const pw = this.viewport.pixelWidth ?? Math.round(width * dpr);
		const ph = this.viewport.pixelHeight ?? Math.round(height * dpr);

		gl.viewport(0, 0, pw, ph);
		const bg = this.plotBgRgba;
		gl.clearColor(bg[0], bg[1], bg[2], 1);
		gl.clear(gl.COLOR_BUFFER_BIT);

		st.useMain();
		gl.uniform4f(
			st.locs.padLoc,
			padding.top * dpr,
			padding.right * dpr,
			padding.bottom * dpr,
			padding.left * dpr,
		);
		gl.uniform2f(st.locs.resLoc, pw, ph);
		gl.uniform1f(st.locs.dprLoc, dpr);
		st.lpSetResolution(pw, ph);

		let overlayBuf = this.buffers.get("__overlay");
		if (!overlayBuf) {
			const b = gl.createBuffer();
			if (b) {
				overlayBuf = b;
				this.buffers.set("__overlay", overlayBuf);
			}
		}
		if (overlayBuf) {
			drawOverlay(st, this.overlay, overlayBuf);
		}

		st.setScreenSpace(0);
		gl.enable(gl.SCISSOR_TEST);
		gl.scissor(
			padding.left * dpr,
			padding.bottom * dpr,
			chartWidth * dpr,
			chartHeight * dpr,
		);

		const plotBgRgba = this.plotBgRgba;

		for (let idx = 0; idx < this.seriesList.length; idx++) {
			const s = this.seriesList[idx];
			if (s.hidden) continue;

			const xAxis = getAxisById(xAxes, s.xAxisId || DEFAULT_X_AXIS_ID);
			const yAxis = getAxisById(yAxes, s.yAxisId);
			if (!xAxis || !yAxis) continue;

			const xData = s.xData;
			const yData = s.yData;
			const xRef = s.xRef;
			const yRef = s.yRef;

			// Ranges and the uniform transform are in scale space: data units
			// on linear axes, decades on log axes (where the shader maps
			// log10(ref + v) instead of the ref-relative v).
			const xLog = xAxis.scale === "log";
			const yLog = yAxis.scale === "log";
			const xLo = xLog ? Math.log10(xAxis.min) : xAxis.min - xRef;
			const yLo = yLog ? Math.log10(yAxis.min) : yAxis.min - yRef;
			const xRange =
				(xLog ? Math.log10(xAxis.max) - xLo : xAxis.max - xAxis.min) || 1;
			const yRange =
				(yLog ? Math.log10(yAxis.max) - yLo : yAxis.max - yAxis.min) || 1;

			const isMonotonic = getOrComputeMonotonicity(xData, this.monoCache);
			const cachedSegments = getOrComputeSegments(xData, yData, this.segmentCache);
			const { sliceStart, sliceEnd } = computeDataSlice(
				xData,
				xAxis.min,
				xAxis.max,
				xRef,
				isMonotonic,
			);

			const xScaleVal = (chartWidth * dpr) / xRange;
			const xOffsetVal = padding.left * dpr - xLo * xScaleVal;
			const yScaleVal =
				(padding.top * dpr - (height - padding.bottom) * dpr) / yRange;
			const yOffsetVal = (height - padding.bottom) * dpr - yLo * yScaleVal;

			const xBuffer = getOrInitBuffer(gl, xData, this.columnBuffers);
			const yBuffer = getOrInitBuffer(gl, yData, this.columnBuffers);
			// Skip just this series: returning would leave the rest of the frame
			// (other series, labels) undrawn.
			if (!xBuffer || !yBuffer) continue;

			const drawRanges = this.drawRangesScratch;
			computeDrawRanges(
				cachedSegments,
				isMonotonic,
				sliceStart,
				sliceEnd,
				drawRanges,
			);

			st.setXScaleOff(xScaleVal, xOffsetVal);
			st.setYScaleOff(yScaleVal, yOffsetVal);
			st.setLogRef(+xLog, +yLog, xLog ? xRef : 0, yLog ? yRef : 0);

			/** @type {SeriesDrawBundle} */
			const bundle = {
				xData,
				yData,
				xRef,
				yRef,
				xAxisMin: xAxis.min,
				xAxisMax: xAxis.max,
				xRange,
				yRange,
				xLog,
				yLog,
				chartWidth,
				chartHeight,
				padding,
				height,
				dpr,
				xScale: xScaleVal,
				xOff: xOffsetVal,
				yScale: yScaleVal,
				yOff: yOffsetVal,
				lineColorRgba: s.lineColorRgba,
				pointColorRgba: s.pointColorRgba,
				plotBgRgba,
				isHighlighted: this.highlightedSeriesId === s.id,
				isMonotonic,
				cachedSegments,
				drawRanges,
				xBuffer,
				yBuffer,
				sliceStart,
				sliceEnd,
				lineStyle: s.lineStyle,
				pointStyle: s.pointStyle,
				lineWidth: s.lineWidth,
			};

			drawSeriesLines(
				st,
				bundle,
				this.decimCache,
				this.decimScratch,
				this.dashBuffers,
				this.segParams,
				s.id,
				this.interacting,
			);
			drawSeriesPoints(
				st,
				bundle,
				this.pointDecimCache,
				this.pointDecimScratch,
				this.interacting,
			);
		}
		gl.disable(gl.SCISSOR_TEST);

		this.drawLabels(pw, ph, dpr);
	}

	/**
	 * Atlas-based label pass: chrome quads first (secondary-label backgrounds
	 * and separators, solid geometry via the main program), then one instanced
	 * textured-quad draw for all label texts.
	 * @private
	 * @param {number} pw
	 * @param {number} ph
	 * @param {number} dpr
	 * @returns {void}
	 */
	drawLabels(pw, ph, dpr) {
		const labels = this.labels;
		if (labels.length === 0) return;
		const { gl, st } = this;

		this.labelAtlas ??= new GlLabelAtlas(gl);
		const atlas = this.labelAtlas;
		atlas.setDpr(dpr);

		if (this.labelInstScratch.length < labels.length * LABEL_INST_FLOATS) {
			this.labelInstScratch = new Float32Array(
				labels.length * LABEL_INST_FLOATS * 2,
			);
		}
		const inst = this.labelInstScratch;
		let n = 0;
		/** @type {Map<string, number[]>} */
		const chromeByColor = new Map();
		/**
		 * @param {string} color
		 * @param {number} x
		 * @param {number} y
		 * @param {number} w
		 * @param {number} h
		 */
		const pushRect = (color, x, y, w, h) => {
			let verts = chromeByColor.get(color);
			if (!verts) {
				verts = [];
				chromeByColor.set(color, verts);
			}
			const x0 = x * dpr;
			const y0 = y * dpr;
			const x1 = (x + w) * dpr;
			const y1 = (y + h) * dpr;
			verts.push(x0, y0, x1, y0, x0, y1, x0, y1, x1, y0, x1, y1);
		};

		// An atlas overflow mid-pass resets it and overwrites regions already
		// handed out this frame, so redo the pass against the fresh atlas. One
		// retry suffices unless this frame's labels alone overflow the atlas,
		// in which case nothing can fit them all anyway.
		for (let pass = 0; pass < 2; pass++) {
			const generation = atlas.generation;
			n = 0;
			chromeByColor.clear();
			this.labelCuller.reset();
			for (const l of labels) {
				/** @type {LabelRun[]} */
				let runs;
				if (l.segments) {
					runs = l.segments;
				} else {
					this.singleRun[0].text = l.text;
					this.singleRun[0].color = l.color;
					runs = this.singleRun;
				}
				const region = atlas.ensure(runs, l.font);
				if (!region) continue;
				if (!this.labelCuller.accept(l, region.cssWidth)) continue;

				// Chrome sized from the measured text, mirroring the old 2D canvas
				// secondary-label drawing (bg rect 14px tall, 2px separator).
				if (l.bg) pushRect(l.bg, l.x - 2, l.y - 12, region.cssWidth + 4, 14);
				if (l.tick) pushRect(l.tick.color, l.tick.x - 1, l.y - 12, 2, 14);

				let offX = -region.pad;
				if (l.align === "center") offX -= region.cssWidth / 2;
				else if (l.align === "right") offX -= region.cssWidth;
				const offY =
					l.baseline === "middle"
						? -region.cssHeight / 2 - region.pad
						: -region.ascent - region.pad;

				// Whole device pixels for anchor and offset: the region is 1:1 with
				// screen pixels and rotations are quarter turns, so every corner
				// lands on a pixel edge and NEAREST sampling stays exact.
				const o = n * LABEL_INST_FLOATS;
				inst[o] = Math.round(l.x * dpr);
				inst[o + 1] = Math.round(l.y * dpr);
				inst[o + 2] = Math.round(offX * dpr);
				inst[o + 3] = Math.round(offY * dpr);
				inst[o + 4] = region.wPx;
				inst[o + 5] = region.hPx;
				inst[o + 6] = region.u0;
				inst[o + 7] = region.v0;
				inst[o + 8] = region.uw;
				inst[o + 9] = region.vh;
				inst[o + 10] = l.rot ?? 0;
				n++;
			}
			if (atlas.generation === generation) break;
		}
		if (n === 0) return;

		if (chromeByColor.size > 0) {
			const chrome = this.labelChrome;
			let total = 0;
			for (const verts of chromeByColor.values()) total += verts.length;
			if (chrome.packed.length < total)
				chrome.packed = new Float32Array(total * 2);
			chrome.groups.length = 0;
			let p = 0;
			for (const [color, verts] of chromeByColor) {
				chrome.groups.push({
					topology: "TRIANGLES",
					rgba: cssToRgbaWithAlpha(color, 1),
					width: 1,
					offset: p / 2,
					count: verts.length / 2,
				});
				chrome.packed.set(verts, p);
				p += verts.length;
			}
			chrome.packedLen = p;
			let chromeBuf = this.buffers.get("__labelChrome");
			if (!chromeBuf) {
				const b = gl.createBuffer();
				if (b) {
					chromeBuf = b;
					this.buffers.set("__labelChrome", chromeBuf);
				}
			}
			if (chromeBuf) drawOverlay(st, chrome, chromeBuf);
		}

		let instBuf = this.buffers.get("__labels");
		if (!instBuf) {
			const b = gl.createBuffer();
			if (!b) return;
			instBuf = b;
			this.buffers.set("__labels", instBuf);
		}

		st.useLabel();
		gl.uniform2f(this.labelLocs.resLoc, pw, ph);
		gl.activeTexture(gl.TEXTURE0);
		gl.bindTexture(gl.TEXTURE_2D, atlas.texture);

		gl.bindBuffer(gl.ARRAY_BUFFER, instBuf);
		gl.bufferData(
			gl.ARRAY_BUFFER,
			inst.subarray(0, n * LABEL_INST_FLOATS),
			gl.STREAM_DRAW,
		);
		const ll = this.labelLocs;
		st.enableAttrib(ll.anchorLoc, 1);
		gl.vertexAttribPointer(
			ll.anchorLoc,
			2,
			gl.FLOAT,
			false,
			LABEL_INST_STRIDE,
			0,
		);
		st.enableAttrib(ll.offLoc, 1);
		gl.vertexAttribPointer(ll.offLoc, 2, gl.FLOAT, false, LABEL_INST_STRIDE, 8);
		st.enableAttrib(ll.sizeLoc, 1);
		gl.vertexAttribPointer(ll.sizeLoc, 2, gl.FLOAT, false, LABEL_INST_STRIDE, 16);
		st.enableAttrib(ll.uvrectLoc, 1);
		gl.vertexAttribPointer(
			ll.uvrectLoc,
			4,
			gl.FLOAT,
			false,
			LABEL_INST_STRIDE,
			24,
		);
		st.enableAttrib(ll.rotLoc, 1);
		gl.vertexAttribPointer(ll.rotLoc, 1, gl.FLOAT, false, LABEL_INST_STRIDE, 40);

		gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, n);
	}

	/** @returns {void} */
	dispose() {
		const { gl } = this;
		this.labelAtlas?.dispose();
		if (this.ready) {
			gl.deleteProgram(this.main.program);
			gl.deleteShader(this.main.vs);
			gl.deleteShader(this.main.fs);
			gl.deleteProgram(this.line.program);
			gl.deleteShader(this.line.vs);
			gl.deleteShader(this.line.fs);
			gl.deleteProgram(this.label.program);
			gl.deleteShader(this.label.vs);
			gl.deleteShader(this.label.fs);
		}
		gl.getExtension("WEBGL_lose_context")?.loseContext();
	}
}

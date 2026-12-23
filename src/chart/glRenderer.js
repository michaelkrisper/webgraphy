/*
 * Draws the plot with WebGL 2: grid and axes, the series, the text.
 *
 * Series lines are triangles, as drivers draw native lines only 1 px wide.
 * Their samples come straight from the columns, uploaded once: a pan or zoom
 * only changes how the shader places them.
 */

import { getAxisById } from "../utils/axisId.js";
import { toScale } from "../utils/axisScale.js";
import { cssToRgba } from "../utils/colors.js";
import { dashScale, highlightedLineWidth } from "../utils/lineWidth.js";
import { DASH_FLOATS, dashSegments } from "./dashes.js";
import { LabelPainter } from "./labelPainter.js";
import { Levels } from "./levels.js";
import { createProgram } from "./program.js";
import { findRuns, isSorted, visibleRuns } from "./runs.js";
import { LABEL_SHADERS, LINE_SHADERS, SHAPE_SHADERS } from "./shaders.js";

/** @import { SeriesConfig } from "../services/persistence.js" */
/** @import { Runs } from "../utils/decimation.js" */
/** @import { DashScale } from "./dashes.js" */
/** @import { Level } from "./levels.js" */
/** @import { Program } from "./program.js" */
/** @import { AxisRange, Label, SceneContext, Shape } from "./scene.js" */

/**
 * Why nothing can be drawn: the browser gave no WebGL 2, or the driver did not
 * take the shaders.
 * @typedef {"no-webgl2" | "shader"} RenderFailure
 */

/**
 * @typedef {object} RenderSeries
 * @property {string} id
 * @property {string} xAxisId
 * @property {string} yAxisId
 * @property {Float32Array} x
 * @property {Float32Array} y
 * @property {number} xRef added to x
 * @property {number} yRef
 * @property {string} lineColor
 * @property {string} pointColor
 * @property {SeriesConfig["lineStyle"]} lineStyle
 * @property {SeriesConfig["pointStyle"]} pointStyle
 * @property {number} lineWidth
 */

/**
 * What is worked out once for a series and its columns.
 * @typedef {object} Prepared
 * @property {Runs} runs
 * @property {Levels} lines
 * @property {Levels} points
 * @property {{ key: string, of: Float32Array, segments: Float32Array } | null} dashes
 */

/** @typedef {{ x: Float32Array, y: Float32Array, runs: Runs }} Samples */

/**
 * The scene and the size of the canvas in device pixels.
 * @typedef {SceneContext & { dpr: number, pixelWidth: number, pixelHeight: number }} CanvasScene
 */

const FORMS = { circle: 0, square: 1, cross: 2 };
const FILLED = 3;
const DASHES = { solid: [0, 0], dashed: [8, 6], dotted: [2, 4] };

export class GlRenderer {
	/** @type {RenderSeries[]} */
	series = [];
	/** By series id. @type {Map<string, Prepared>} */
	prepared = new Map();
	/** @type {Map<Float32Array, WebGLBuffer>} */
	buffers = new Map();

	/**
	 * @param {OffscreenCanvas} canvas
	 * @param {(failure: RenderFailure) => void} onFailure
	 * @returns {GlRenderer | null} null if nothing can be drawn, at least until
	 *   a lost context is restored
	 */
	static create(canvas, onFailure) {
		const gl = canvas.getContext("webgl2", { antialias: true, alpha: false });
		if (!gl) onFailure("no-webgl2");
		if (!gl || gl.isContextLost()) return null;
		const shapes = createProgram(gl, SHAPE_SHADERS);
		const lines = createProgram(gl, LINE_SHADERS);
		const labels = createProgram(gl, LABEL_SHADERS);
		if (shapes && lines && labels)
			return new GlRenderer(gl, shapes, lines, labels);
		// Without a context every shader fails.
		if (!gl.isContextLost()) onFailure("shader");
		return null;
	}

	/**
	 * @param {WebGL2RenderingContext} gl
	 * @param {Program} shapes
	 * @param {Program} lines
	 * @param {Program} labels
	 */
	constructor(gl, shapes, lines, labels) {
		this.gl = gl;
		this.shapes = shapes;
		this.lines = lines;
		this.labels = new LabelPainter(gl, labels);
		this.shapeBuffer = gl.createBuffer();

		gl.enable(gl.BLEND);
		gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
		gl.bindVertexArray(shapes.attributes);
		for (const location of [0, 1]) gl.enableVertexAttribArray(location);
		gl.bindVertexArray(lines.attributes);
		for (const location of [0, 1, 2, 3, 4]) {
			gl.enableVertexAttribArray(location);
			gl.vertexAttribDivisor(location, 1);
		}
	}

	/** @param {RenderSeries[]} series */
	setSeries(series) {
		const before = new Map(this.series.map((s) => [s.id, s]));
		const columns = new Set(series.flatMap(({ x, y }) => [x, y]));
		for (const s of series) {
			const old = before.get(s.id);
			if (old?.x === s.x && old.y === s.y && old.xRef === s.xRef)
				before.delete(s.id);
		}
		for (const { id, x, y } of before.values()) {
			const prepared = this.prepared.get(id);
			this.prepared.delete(id);
			prepared?.lines.clear();
			prepared?.points.clear();
			if (prepared?.dashes) this.release(prepared.dashes.segments);
			if (!columns.has(x)) this.release(x);
			if (!columns.has(y)) this.release(y);
		}
		this.series = series;
	}

	/**
	 * @param {CanvasScene} context
	 * @param {{ shapes: Shape[], labels: Label[] }} scene
	 * @param {readonly AxisRange[]} xRanges
	 * @param {readonly AxisRange[]} yRanges
	 * @param {boolean} moving draws a little coarser to keep up with the hand
	 * @param {string | null} highlight id of the series to emphasise
	 */
	draw(context, scene, xRanges, yRanges, moving, highlight) {
		const { gl } = this;
		const { width, height, padding, dpr, theme } = context;
		const plotWidth = (width - padding.left - padding.right) * dpr;
		const plotHeight = (height - padding.top - padding.bottom) * dpr;
		if (plotWidth <= 0 || plotHeight <= 0) return;

		gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
		const background = cssToRgba(theme.plotBg);
		gl.clearColor(...background);
		gl.clear(gl.COLOR_BUFFER_BIT);
		this.drawShapes(scene.shapes, dpr);

		gl.enable(gl.SCISSOR_TEST);
		const left = padding.left * dpr;
		const bottom = padding.bottom * dpr;
		gl.scissor(left, bottom, plotWidth, plotHeight);
		for (const s of this.series) {
			const xRange = getAxisById(xRanges, s.xAxisId);
			const yRange = getAxisById(yRanges, s.yAxisId);
			if (!xRange || !yRange) continue;
			const xLog = xRange.scale === "log";
			const yLog = yRange.scale === "log";
			// The columns hold offsets from their reference; on a log axis the
			// shader adds it.
			const x0 = xLog ? Math.log10(xRange.min) : xRange.min - s.xRef;
			const y0 = yLog ? Math.log10(yRange.min) : yRange.min - s.yRef;
			const xScale =
				plotWidth / (toScale(xRange.max, xLog) - toScale(xRange.min, xLog) || 1);
			const yScale =
				-plotHeight / (toScale(yRange.max, yLog) - toScale(yRange.min, yLog) || 1);
			const y = (height - padding.bottom) * dpr - y0 * yScale;
			for (const { program, u } of [this.shapes, this.lines]) {
				gl.useProgram(program);
				gl.uniform4f(u.scale, xScale, left - x0 * xScale, yScale, y);
				gl.uniform4f(u.log_ref, +xLog, +yLog, s.xRef, s.yRef);
			}

			const prepared = this.prepare(s);
			const visible = {
				x: s.x,
				y: s.y,
				runs: visibleRuns(prepared.runs, s.x, s.xRef, xRange.min, xRange.max),
			};
			let count = 0;
			for (let r = 1; r < visible.runs.length; r += 2) count += visible.runs[r];
			const canDecimate = isSorted(s.x);
			const isHighlighted = s.id === highlight;
			/** @param {Levels} levels @param {number} buckets */
			const level = (levels, buckets) =>
				levels.get(xRange.min, xRange.max, buckets, xLog, moving);

			if (s.lineStyle !== "none") {
				const isSolid = s.lineStyle === "solid";
				// With three buckets per pixel nothing is missing. Between dashes
				// nobody can tell.
				const samples =
					canDecimate && count > 4 * plotWidth
						? level(prepared.lines, (isSolid ? 3 : 1) * plotWidth)
						: visible;
				const lineWidth = isHighlighted
					? highlightedLineWidth(s.lineWidth)
					: s.lineWidth;
				this.useLines(s, lineWidth * dpr, dpr);
				if (isSolid) this.drawLines(samples);
				else this.drawDashes(s, prepared, samples, { xLog, yLog, xScale, yScale });
			}
			if (s.pointStyle !== "none") {
				const samples =
					moving && canDecimate && count > plotWidth
						? level(prepared.points, plotWidth)
						: visible;
				this.drawPoints(s, samples, background, isHighlighted, dpr);
			}
		}
		gl.disable(gl.SCISSOR_TEST);
		this.labels.draw(scene.labels, theme.fontFamily, dpr);
	}

	/** @param {RenderSeries} series */
	prepare({ id, x, y, xRef }) {
		let prepared = this.prepared.get(id);
		if (!prepared) {
			const runs = findRuns(x, y);
			/** @param {Level} level */
			const drop = (level) => {
				this.release(level.x);
				this.release(level.y);
			};
			prepared = {
				runs,
				lines: new Levels(x, y, runs, xRef, drop),
				points: new Levels(x, y, runs, xRef, drop),
				dashes: null,
			};
			this.prepared.set(id, prepared);
		}
		return prepared;
	}

	/**
	 * Binds the buffer with `data`, uploaded on first use.
	 * @param {Float32Array} data
	 */
	bind(data) {
		const { gl } = this;
		const buffer = this.buffers.get(data);
		if (buffer) {
			gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
			return;
		}
		const created = gl.createBuffer();
		gl.bindBuffer(gl.ARRAY_BUFFER, created);
		gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
		this.buffers.set(data, created);
	}

	/** @param {Float32Array} data */
	release(data) {
		this.gl.deleteBuffer(this.buffers.get(data) ?? null);
		this.buffers.delete(data);
	}

	/**
	 * Attributes from the bound buffer, one number each.
	 * @param {number[]} locations
	 * @param {number} stride in numbers
	 * @param {number} first
	 */
	point(locations, stride, first) {
		const { gl } = this;
		locations.forEach((location, i) => {
			gl.vertexAttribPointer(
				location,
				1,
				gl.FLOAT,
				false,
				stride * 4,
				(first + i) * 4,
			);
		});
	}

	/**
	 * @param {readonly Shape[]} shapes
	 * @param {number} dpr
	 */
	drawShapes(shapes, dpr) {
		const { gl } = this;
		const { program, attributes, u } = this.shapes;
		gl.useProgram(program);
		gl.bindVertexArray(attributes);
		gl.uniform2f(u.resolution, gl.drawingBufferWidth, gl.drawingBufferHeight);
		gl.uniform4f(u.scale, dpr, 0, dpr, 0);
		gl.uniform4f(u.log_ref, 0, 0, 0, 0);
		gl.uniform1i(u.form, FILLED);
		gl.bindBuffer(gl.ARRAY_BUFFER, this.shapeBuffer);
		this.point([0, 1], 2, 0);
		for (const { filled, color, opacity, width, points } of shapes) {
			gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(points), gl.STREAM_DRAW);
			gl.uniform4f(u.color, ...cssToRgba(color, opacity));
			gl.lineWidth(width);
			gl.drawArrays(filled ? gl.TRIANGLES : gl.LINES, 0, points.length / 2);
		}
	}

	/**
	 * @param {RenderSeries} series
	 * @param {number} width
	 * @param {number} dpr
	 */
	useLines({ lineColor, lineStyle, lineWidth }, width, dpr) {
		const { gl } = this;
		const { attributes, u } = this.lines;
		gl.bindVertexArray(attributes);
		gl.uniform2f(u.resolution, gl.drawingBufferWidth, gl.drawingBufferHeight);
		gl.uniform4f(u.color, ...cssToRgba(lineColor));
		gl.uniform1f(u.width, width);
		const [dash, gap] = DASHES[/** @type {"solid"} */ (lineStyle)];
		const unit = dashScale(lineWidth) * dpr;
		gl.uniform2f(u.dash, dash * unit, gap * unit);
	}

	/**
	 * Each segment takes its start from one sample and its end from the next,
	 * so the columns are bound twice, one number apart.
	 * @param {Samples} samples
	 */
	drawLines({ x, y, runs }) {
		const { gl } = this;
		gl.disableVertexAttribArray(4);
		for (let r = 0; r < runs.length; r += 2) {
			if (runs[r + 1] < 2) continue;
			this.bind(x);
			this.point([0, 2], 1, runs[r]);
			this.bind(y);
			this.point([1, 3], 1, runs[r]);
			gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, runs[r + 1] - 1);
		}
	}

	/**
	 * @param {RenderSeries} series
	 * @param {Prepared} prepared
	 * @param {Samples} samples
	 * @param {DashScale} scale
	 */
	drawDashes({ xRef, yRef }, prepared, samples, scale) {
		const { gl } = this;
		const { runs } = samples;
		// A pan leaves all of it as it is, as long as the same samples are in
		// view.
		const key = `${Object.values(scale)} ${yRef} ${runs[0]} ${runs.length} ${runs.at(-2)} ${runs.at(-1)}`;
		let { dashes } = prepared;
		if (dashes?.key !== key || dashes.of !== samples.x) {
			if (dashes) this.release(dashes.segments);
			const segments = dashSegments(samples, xRef, yRef, scale);
			dashes = prepared.dashes = { key, of: samples.x, segments };
		}
		this.bind(dashes.segments);
		gl.enableVertexAttribArray(4);
		this.point([0, 1, 2, 3, 4], DASH_FLOATS, 0);
		const count = dashes.segments.length / DASH_FLOATS;
		gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, count);
	}

	/**
	 * Markers, on a halo in the colour of the background.
	 * @param {RenderSeries} series
	 * @param {Samples} samples
	 * @param {[number, number, number, number]} background
	 * @param {boolean} isHighlighted
	 * @param {number} dpr
	 */
	drawPoints(
		{ pointStyle, pointColor },
		samples,
		background,
		isHighlighted,
		dpr,
	) {
		const { gl } = this;
		const { program, attributes, u } = this.shapes;
		const { x, y, runs } = samples;
		gl.useProgram(program);
		gl.bindVertexArray(attributes);
		gl.uniform1i(u.form, FORMS[/** @type {"circle"} */ (pointStyle)]);
		this.bind(x);
		this.point([0], 1, 0);
		this.bind(y);
		this.point([1], 1, 0);
		const size = isHighlighted ? 8 : 6;
		const halo = pointStyle === "cross" ? 3 : 2;
		/** @param {[number, number, number, number]} color @param {number} size */
		const draw = (color, size) => {
			gl.uniform4f(u.color, ...color);
			gl.uniform1f(u.size, size * dpr);
			for (let r = 0; r < runs.length; r += 2)
				gl.drawArrays(gl.POINTS, runs[r], runs[r + 1]);
		};
		draw(background, size + halo);
		draw(cssToRgba(pointColor), size);
	}
}

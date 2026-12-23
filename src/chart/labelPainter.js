import { cssFont } from "../utils/measureText.js";

/** @import { Program } from "./program.js" */
/** @import { Label } from "./scene.js" */

/**
 * A text in the atlas.
 * @typedef {object} Region
 * @property {number} x in device pixels, as are y, w and h
 * @property {number} y
 * @property {number} w
 * @property {number} h
 * @property {number} textWidth in CSS pixels
 * @property {number} ascent
 * @property {number} descent
 */

const ATLAS_WIDTH = 2048;
const ATLAS_HEIGHT = 1024;
/** Room around each text for its soft edge, in CSS pixels. */
const PAD = 2;
/** Per label: anchor (2), offset (2), region (4), turn. */
const FLOATS = 9;

/**
 * Draws text. Every text is written once into a texture, the atlas, and from
 * then on only copied from there, pixel by pixel. When the atlas is full it is
 * begun anew.
 */
export class LabelPainter {
	/** @type {Map<string, Region | null>} null if too wide for the atlas */
	regions = new Map();
	dpr = 0;
	// Where the next text goes.
	x = 0;
	y = 0;
	rowHeight = 0;
	/** Of the labels to draw. @type {number[]} */
	instances = [];

	/**
	 * @param {WebGL2RenderingContext} gl
	 * @param {Program} program
	 */
	constructor(gl, program) {
		this.gl = gl;
		this.program = program;
		this.canvas = new OffscreenCanvas(1, 1);
		this.pen = /** @type {OffscreenCanvasRenderingContext2D} */ (
			this.canvas.getContext("2d")
		);
		gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
		gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, ATLAS_WIDTH, ATLAS_HEIGHT);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
		gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);

		gl.bindVertexArray(program.attributes);
		this.buffer = gl.createBuffer();
		gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
		let offset = 0;
		[2, 2, 4, 1].forEach((size, location) => {
			gl.enableVertexAttribArray(location);
			gl.vertexAttribDivisor(location, 1);
			gl.vertexAttribPointer(
				location,
				size,
				gl.FLOAT,
				false,
				FLOATS * 4,
				offset * 4,
			);
			offset += size;
		});
	}

	/**
	 * @param {readonly Label[]} labels
	 * @param {string} family
	 * @param {number} dpr
	 */
	draw(labels, family, dpr) {
		const { gl, program } = this;
		if (dpr !== this.dpr) this.empty();
		this.dpr = dpr;
		gl.useProgram(program.program);
		gl.bindVertexArray(program.attributes);
		const { drawingBufferWidth: width, drawingBufferHeight: height } = gl;
		gl.uniform2f(program.u.resolution, width, height);
		for (const label of labels) {
			const region = this.region(label, family);
			if (!region) continue;
			const { textWidth, ascent, descent } = region;
			const { x, y, align, baseline, turn } = label;
			const before = align === "left" ? 0 : align === "center" ? 0.5 : 1;
			const above = baseline === "middle" ? (ascent + descent) / 2 : ascent;
			// On whole pixels, so that the copy is exact.
			this.instances.push(
				Math.round(x * dpr),
				Math.round(y * dpr),
				Math.round((-PAD - textWidth * before) * dpr),
				Math.round((-PAD - above) * dpr),
				region.x,
				region.y,
				region.w,
				region.h,
				turn,
			);
		}
		this.flush();
	}

	flush() {
		const { gl, instances } = this;
		if (instances.length === 0) return;
		gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
		gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(instances), gl.STREAM_DRAW);
		gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, instances.length / FLOATS);
		instances.length = 0;
	}

	empty() {
		this.regions.clear();
		this.x = this.y = this.rowHeight = 0;
	}

	/**
	 * @param {Label} label
	 * @param {string} family
	 */
	region({ parts, size, bold }, family) {
		const font = cssFont(size, bold, family);
		let key = font;
		for (const { text, color } of parts) key += `\n${color} ${text}`;
		let region = this.regions.get(key);
		if (region === undefined) {
			region = this.write(parts, font);
			this.regions.set(key, region);
		}
		return region;
	}

	/**
	 * @param {Label["parts"]} parts
	 * @param {string} font
	 * @returns {Region | null}
	 */
	write(parts, font) {
		const { gl, canvas, pen, dpr } = this;
		pen.font = font;
		const sizes = parts.map(({ text }) => pen.measureText(text));
		const textWidth = sizes.reduce((sum, { width }) => sum + width, 0);
		const ascent = Math.max(...sizes.map((m) => m.actualBoundingBoxAscent));
		const descent = Math.max(...sizes.map((m) => m.actualBoundingBoxDescent));
		const w = Math.ceil((textWidth + 2 * PAD) * dpr);
		const h = Math.ceil((ascent + descent + 2 * PAD) * dpr);
		if (w > ATLAS_WIDTH || h > ATLAS_HEIGHT) return null;

		if (this.x + w > ATLAS_WIDTH) {
			this.x = 0;
			this.y += this.rowHeight;
			this.rowHeight = 0;
		}
		if (this.y + h > ATLAS_HEIGHT) {
			// Those that point to what is there now.
			this.flush();
			this.empty();
		}
		const { x, y } = this;
		this.x += w;
		this.rowHeight = Math.max(this.rowHeight, h);

		// Also clears it and resets the pen.
		canvas.width = w;
		canvas.height = h;
		pen.scale(dpr, dpr);
		pen.font = font;
		let left = PAD;
		parts.forEach(({ text, color }, i) => {
			pen.fillStyle = color;
			pen.fillText(text, left, PAD + ascent);
			left += sizes[i].width;
		});
		gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
		return { x, y, w, h, textWidth, ascent, descent };
	}
}

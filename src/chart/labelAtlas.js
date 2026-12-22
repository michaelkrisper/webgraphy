/**
 * GPU label atlas for the WebGL renderer.
 *
 * Each unique (font, text-run list) is rasterized once into a shared
 * canvas-backed RGBA texture; drawing afterwards is an instanced textured
 * quad per label. Runs are multi-colored segments (used by y-axis titles),
 * a plain label is a single run.
 *
 * Worker-safe: uses `OffscreenCanvas` when available (always true inside the
 * render worker) and falls back to a DOM canvas on the main-thread path.
 * Regions are shelf-packed and kept until the atlas overflows, which resets
 * it wholesale — live labels re-rasterize lazily on demand. A reset bumps
 * `generation`, so a caller holding regions from before it knows they are
 * stale.
 *
 * Regions are rasterized at device resolution and drawn 1:1 (quarter-turn
 * rotations only, origins snapped to whole device pixels), so the texture is
 * sampled NEAREST: no filtering blur, every texel lands on one pixel.
 * @typedef {object} LabelRun
 * @property {string} text
 * @property {string} color
 */

/**
 * @typedef {object} AtlasRegion
 * @property {number} u0 Normalized UV rect in the atlas texture.
 * @property {number} v0
 * @property {number} uw
 * @property {number} vh
 * @property {number} wPx Region size in device px (text + padding).
 * @property {number} hPx
 * @property {number} cssWidth Text advance width / ascent+descent in CSS px.
 * @property {number} cssHeight
 * @property {number} ascent Padded-top → alphabetic-baseline distance, CSS px.
 * @property {number} pad Anti-aliasing bleed margin, CSS px per side.
 */

const ATLAS_WIDTH = 2048;
const ATLAS_HEIGHT = 1024;
const PAD = 2;
const MAX_REGIONS = 4096;

const FONT_SIZE_RE = /(\d+(?:\.\d+)?)px/;

/** @typedef {OffscreenCanvas | HTMLCanvasElement} AnyCanvas */
/**
 * @typedef {OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D} AnyCanvas2D
 */

/**
 * @param {number} width
 * @param {number} height
 * @returns {AnyCanvas | null}
 */
function makeCanvas(width, height) {
	if (typeof OffscreenCanvas !== "undefined") {
		return new OffscreenCanvas(width, height);
	}
	if (typeof document !== "undefined") {
		const c = document.createElement("canvas");
		c.width = width;
		c.height = height;
		return c;
	}
	return null;
}

export class GlLabelAtlas {
	/** @private @readonly @type {WebGL2RenderingContext} */
	gl;
	/** @type {WebGLTexture | null} */
	texture = null;
	/** @private @type {AnyCanvas | null} */
	scratch = null;
	/** @private @type {AnyCanvas2D | null} */
	scratchCtx = null;
	/** @private @type {Map<string, AtlasRegion | null>} */
	regions = new Map();
	/** @private */
	cursorX = 0;
	/** @private */
	cursorY = 0;
	/** @private */
	rowHeight = 0;
	/** @private */
	dpr = 1;
	/** @private */
	failed = false;
	/** Bumped on every reset; regions from an older generation are stale. */
	generation = 0;

	/** @param {WebGL2RenderingContext} gl */
	constructor(gl) {
		this.gl = gl;
		const tex = gl.createTexture();
		if (!tex) {
			this.failed = true;
			return;
		}
		this.texture = tex;
		gl.bindTexture(gl.TEXTURE_2D, tex);
		gl.texImage2D(
			gl.TEXTURE_2D,
			0,
			gl.RGBA,
			ATLAS_WIDTH,
			ATLAS_HEIGHT,
			0,
			gl.RGBA,
			gl.UNSIGNED_BYTE,
			null,
		);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
	}

	/**
	 * A DPR change re-rasterizes everything (regions reset, lazily refilled).
	 * @param {number} dpr
	 * @returns {void}
	 */
	setDpr(dpr) {
		if (dpr === this.dpr) return;
		this.dpr = dpr;
		this.reset();
	}

	/**
	 * @private
	 * @returns {void}
	 */
	reset() {
		this.generation++;
		this.regions.clear();
		this.cursorX = 0;
		this.cursorY = 0;
		this.rowHeight = 0;
	}

	/**
	 * @private
	 * @returns {AnyCanvas2D | null}
	 */
	ensureScratch() {
		if (this.scratchCtx) return this.scratchCtx;
		if (this.failed) return null;
		this.scratch = makeCanvas(1, 1);
		const ctx = /** @type {AnyCanvas2D | null} */ (
			this.scratch?.getContext("2d")
		);
		if (!ctx) {
			this.failed = true;
			return null;
		}
		this.scratchCtx = ctx;
		return ctx;
	}

	/**
	 * Region for the given runs, rasterizing + uploading on first sight.
	 * Returns null when 2D rasterization is unavailable in this environment.
	 * @param {LabelRun[]} runs
	 * @param {string} font
	 * @returns {AtlasRegion | null}
	 */
	ensure(runs, font) {
		if (this.failed || !this.texture) return null;
		let key = font;
		for (const r of runs) key += `${r.color}${r.text}`;
		const cached = this.regions.get(key);
		if (cached !== undefined) return cached;

		const ctx = this.ensureScratch();
		if (!ctx) return null;

		ctx.font = font;
		const fontSize = Number.parseFloat(FONT_SIZE_RE.exec(font)?.[1] ?? "10");
		let cssWidth = 0;
		let maxAscent = 0;
		let maxDescent = 0;
		let hasMetrics = false;
		/** @type {number[]} */
		const widths = [];
		for (const r of runs) {
			const m = ctx.measureText(r.text);
			widths.push(m.width);
			cssWidth += m.width;
			// Older TextMetrics may lack the bounding-box fields; fall back to
			// font-size heuristics below.
			if (m.actualBoundingBoxAscent !== undefined) {
				hasMetrics = true;
				maxAscent = Math.max(maxAscent, m.actualBoundingBoxAscent);
				maxDescent = Math.max(maxDescent, m.actualBoundingBoxDescent ?? 0);
			}
		}
		const ascent = hasMetrics ? maxAscent : fontSize * 0.8;
		const descent = hasMetrics ? maxDescent : fontSize * 0.25;
		const cssHeight = ascent + descent;
		const dpr = this.dpr;
		const wPx = Math.max(1, Math.ceil((cssWidth + 2 * PAD) * dpr));
		const hPx = Math.max(1, Math.ceil((cssHeight + 2 * PAD) * dpr));

		if (wPx > ATLAS_WIDTH) {
			// Pathological label; remember the failure so it isn't re-measured.
			this.regions.set(key, null);
			return null;
		}
		if (this.regions.size >= MAX_REGIONS) this.reset();
		if (this.cursorX + wPx > ATLAS_WIDTH) {
			this.cursorX = 0;
			this.cursorY += this.rowHeight;
			this.rowHeight = 0;
		}
		if (this.cursorY + hPx > ATLAS_HEIGHT) {
			// Atlas full: drop everything; live labels re-rasterize on demand.
			this.reset();
		}

		// Rasterize into the scratch canvas sized exactly to the region, so the
		// texSubImage2D upload overwrites the whole region including padding.
		const scratch = /** @type {AnyCanvas} */ (this.scratch);
		scratch.width = wPx;
		scratch.height = hPx;
		ctx.clearRect(0, 0, wPx, hPx);
		ctx.scale(dpr, dpr);
		ctx.font = font;
		ctx.textAlign = "left";
		ctx.textBaseline = "alphabetic";
		let x = PAD;
		for (let i = 0; i < runs.length; i++) {
			ctx.fillStyle = runs[i].color;
			ctx.fillText(runs[i].text, x, PAD + ascent);
			x += widths[i];
		}
		ctx.setTransform(1, 0, 0, 1, 0, 0);

		const { gl } = this;
		gl.bindTexture(gl.TEXTURE_2D, this.texture);
		gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
		gl.texSubImage2D(
			gl.TEXTURE_2D,
			0,
			this.cursorX,
			this.cursorY,
			gl.RGBA,
			gl.UNSIGNED_BYTE,
			/** @type {TexImageSource} */ (scratch),
		);
		gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);

		/** @type {AtlasRegion} */
		const region = {
			u0: this.cursorX / ATLAS_WIDTH,
			v0: this.cursorY / ATLAS_HEIGHT,
			uw: wPx / ATLAS_WIDTH,
			vh: hPx / ATLAS_HEIGHT,
			wPx,
			hPx,
			cssWidth,
			cssHeight,
			ascent,
			pad: PAD,
		};
		this.cursorX += wPx;
		if (hPx > this.rowHeight) this.rowHeight = hPx;
		this.regions.set(key, region);
		return region;
	}

	/** @returns {void} */
	dispose() {
		if (this.texture) this.gl.deleteTexture(this.texture);
		this.texture = null;
		this.regions.clear();
	}
}

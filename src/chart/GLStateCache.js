/**
 * Cached WebGL state for the renderer's draw loop.
 *
 * Each setter is a no-op when the new value matches the cached value, so the
 * driver-side `gl.uniform*` / `gl.lineWidth` / `gl.vertexAttrib*` calls only
 * happen on actual changes. The cache persists across frames and is reset by
 * `reset()` whenever the programs are (re-)linked.
 *
 * Two programs share one cache instance: the "main" program (points and
 * overlay primitives) and the "line" program (instanced triangle lines).
 * Attribute enable/divisor state is global GL state (default VAO) and is
 * therefore tracked once; uniform values are per program, so each program's
 * uniforms get their own cache fields. Every uniform setter first ensures its
 * own program is bound (cached, so redundant `useProgram` calls are free),
 * which makes interleaved line/point drawing per series safe.
 * @typedef {object} WebGLLocations
 * @property {number} xLoc
 * @property {number} yLoc
 * @property {number} otherLoc
 * @property {number} tLoc
 * @property {number} distStartLoc
 * @property {WebGLUniformLocation | null} xScaleOffLoc
 * @property {WebGLUniformLocation | null} yScaleOffLoc
 * @property {WebGLUniformLocation | null} padLoc
 * @property {WebGLUniformLocation | null} resLoc
 * @property {WebGLUniformLocation | null} colorLoc
 * @property {WebGLUniformLocation | null} styleLoc
 * @property {WebGLUniformLocation | null} lineStyleLoc
 * @property {WebGLUniformLocation | null} dprLoc
 * @property {WebGLUniformLocation | null} sizeLoc
 * @property {WebGLUniformLocation | null} screenSpaceLoc
 * @property {WebGLUniformLocation | null} logRefLoc
 */

/**
 * @typedef {object} LineProgramLocations
 * @property {number} x0Loc
 * @property {number} y0Loc
 * @property {number} x1Loc
 * @property {number} y1Loc
 * @property {number} dist0Loc
 * @property {WebGLUniformLocation | null} xScaleOffLoc
 * @property {WebGLUniformLocation | null} yScaleOffLoc
 * @property {WebGLUniformLocation | null} resLoc
 * @property {WebGLUniformLocation | null} colorLoc
 * @property {WebGLUniformLocation | null} widthLoc
 * @property {WebGLUniformLocation | null} dashLoc
 * @property {WebGLUniformLocation | null} logRefLoc
 */

export class GLStateCache {
	/** @readonly @type {WebGL2RenderingContext} */
	gl;
	/** @readonly @type {WebGLLocations} */
	locs;
	/** @type {LineProgramLocations | null} */
	lineLocs = null;

	/** @private @type {WebGLProgram | null} */
	mainProgram = null;
	/** @private @type {WebGLProgram | null} */
	lineProgram = null;
	/** @private @type {WebGLProgram | null} */
	labelProgram = null;
	/** @private @type {WebGLProgram | null} */
	activeProgram = null;

	/** @private */
	colorSet = false;
	/** @private */
	colorR = 0;
	/** @private */
	colorG = 0;
	/** @private */
	colorB = 0;
	/** @private */
	colorA = 0;
	/** @private */
	style = -2;
	/** @private */
	lineStyle = -2;
	/** @private */
	screenSpace = -1;
	/** @private */
	pointSize = -1;
	/** @private */
	lineWidth = -1;
	/** @private */
	xScaleSet = false;
	/** @private */
	xScaleA = 0;
	/** @private */
	xScaleB = 0;
	/** @private */
	yScaleSet = false;
	/** @private */
	yScaleA = 0;
	/** @private */
	yScaleB = 0;
	/** @private @type {number[] | null} */
	logRef = null;
	/** @private @type {Map<number, boolean>} */
	attribEnabled = new Map();
	/** @private @type {Map<number, string>} */
	attribConst = new Map();
	/** @private @type {Map<number, number>} */
	attribDivisor = new Map();

	// Line-program uniform caches.
	/** @private */
	lpColorSet = false;
	/** @private */
	lpColorR = 0;
	/** @private */
	lpColorG = 0;
	/** @private */
	lpColorB = 0;
	/** @private */
	lpColorA = 0;
	/** @private */
	lpXScaleSet = false;
	/** @private */
	lpXScaleA = 0;
	/** @private */
	lpXScaleB = 0;
	/** @private */
	lpYScaleSet = false;
	/** @private */
	lpYScaleA = 0;
	/** @private */
	lpYScaleB = 0;
	/** @private */
	lpResW = -1;
	/** @private */
	lpResH = -1;
	/** @private */
	lpWidth = -1;
	/** @private */
	lpDashA = -1;
	/** @private */
	lpDashB = -1;
	/** @private @type {number[] | null} */
	lpLogRef = null;

	/**
	 * @param {WebGL2RenderingContext} gl
	 * @param {WebGLLocations} locs
	 */
	constructor(gl, locs) {
		this.gl = gl;
		this.locs = locs;
	}

	/**
	 * @param {WebGLProgram} main
	 * @param {WebGLProgram} line
	 * @param {LineProgramLocations} lineLocs
	 * @returns {void}
	 */
	setPrograms(main, line, lineLocs) {
		this.mainProgram = main;
		this.lineProgram = line;
		this.lineLocs = lineLocs;
		this.activeProgram = null;
	}

	/** @returns {void} */
	useMain() {
		if (this.mainProgram && this.activeProgram !== this.mainProgram) {
			this.gl.useProgram(this.mainProgram);
			this.activeProgram = this.mainProgram;
		}
	}

	/** @returns {void} */
	useLine() {
		if (this.lineProgram && this.activeProgram !== this.lineProgram) {
			this.gl.useProgram(this.lineProgram);
			this.activeProgram = this.lineProgram;
		}
	}

	/**
	 * @param {WebGLProgram} program
	 * @returns {void}
	 */
	setLabelProgram(program) {
		this.labelProgram = program;
	}

	/** @returns {void} */
	useLabel() {
		if (this.labelProgram && this.activeProgram !== this.labelProgram) {
			this.gl.useProgram(this.labelProgram);
			this.activeProgram = this.labelProgram;
		}
	}

	/** @returns {void} */
	reset() {
		this.activeProgram = null;
		this.colorSet = false;
		this.style = -2;
		this.lineStyle = -2;
		this.screenSpace = -1;
		this.pointSize = -1;
		this.lineWidth = -1;
		this.xScaleSet = false;
		this.yScaleSet = false;
		this.logRef = null;
		this.attribEnabled.clear();
		this.attribConst.clear();
		this.attribDivisor.clear();
		this.lpColorSet = false;
		this.lpXScaleSet = false;
		this.lpYScaleSet = false;
		this.lpResW = -1;
		this.lpResH = -1;
		this.lpWidth = -1;
		this.lpDashA = -1;
		this.lpDashB = -1;
		this.lpLogRef = null;
	}

	/**
	 * @param {number} r
	 * @param {number} g
	 * @param {number} b
	 * @param {number} a
	 * @returns {void}
	 */
	setColor(r, g, b, a) {
		if (
			this.colorSet &&
			this.colorR === r &&
			this.colorG === g &&
			this.colorB === b &&
			this.colorA === a
		) {
			return;
		}
		this.useMain();
		this.gl.uniform4f(this.locs.colorLoc, r, g, b, a);
		this.colorR = r;
		this.colorG = g;
		this.colorB = b;
		this.colorA = a;
		this.colorSet = true;
	}

	/**
	 * @param {number} v
	 * @returns {void}
	 */
	setStyle(v) {
		if (this.style === v) return;
		this.useMain();
		this.gl.uniform1i(this.locs.styleLoc, v);
		this.style = v;
	}

	/**
	 * @param {number} v
	 * @returns {void}
	 */
	setLineStyle(v) {
		if (this.lineStyle === v) return;
		this.useMain();
		this.gl.uniform1i(this.locs.lineStyleLoc, v);
		this.lineStyle = v;
	}

	/**
	 * @param {number} v
	 * @returns {void}
	 */
	setScreenSpace(v) {
		if (this.screenSpace === v) return;
		this.useMain();
		this.gl.uniform1i(this.locs.screenSpaceLoc, v);
		this.screenSpace = v;
	}

	/**
	 * @param {number} v
	 * @returns {void}
	 */
	setPointSize(v) {
		if (this.pointSize === v) return;
		this.useMain();
		this.gl.uniform1f(this.locs.sizeLoc, v);
		this.pointSize = v;
	}

	/**
	 * @param {number} v
	 * @returns {void}
	 */
	setLineWidth(v) {
		if (this.lineWidth === v) return;
		this.gl.lineWidth(v);
		this.lineWidth = v;
	}

	/**
	 * @param {number} a
	 * @param {number} b
	 * @returns {void}
	 */
	setXScaleOff(a, b) {
		if (this.xScaleSet && this.xScaleA === a && this.xScaleB === b) return;
		this.useMain();
		this.gl.uniform2f(this.locs.xScaleOffLoc, a, b);
		this.xScaleA = a;
		this.xScaleB = b;
		this.xScaleSet = true;
	}

	/**
	 * @param {number} a
	 * @param {number} b
	 * @returns {void}
	 */
	setYScaleOff(a, b) {
		if (this.yScaleSet && this.yScaleA === a && this.yScaleB === b) return;
		this.useMain();
		this.gl.uniform2f(this.locs.yScaleOffLoc, a, b);
		this.yScaleA = a;
		this.yScaleB = b;
		this.yScaleSet = true;
	}

	/**
	 * Per-axis log flags (1 = log10) and the column refPoints the log path
	 * needs to rebuild absolute values. Linear axes pass ref 0 so series
	 * that differ only in refPoint keep hitting the cache.
	 * @param {number} xLog
	 * @param {number} yLog
	 * @param {number} xRef
	 * @param {number} yRef
	 * @returns {void}
	 */
	setLogRef(xLog, yLog, xRef, yRef) {
		if (this.logRef && sameVec4(this.logRef, xLog, yLog, xRef, yRef)) return;
		this.useMain();
		this.gl.uniform4f(this.locs.logRefLoc, xLog, yLog, xRef, yRef);
		this.logRef ??= [0, 0, 0, 0];
		setVec4(this.logRef, xLog, yLog, xRef, yRef);
	}

	/**
	 * @param {number} xLog
	 * @param {number} yLog
	 * @param {number} xRef
	 * @param {number} yRef
	 * @returns {void}
	 */
	lpSetLogRef(xLog, yLog, xRef, yRef) {
		if (this.lpLogRef && sameVec4(this.lpLogRef, xLog, yLog, xRef, yRef)) return;
		this.useLine();
		this.gl.uniform4f(this.lineLocs?.logRefLoc ?? null, xLog, yLog, xRef, yRef);
		this.lpLogRef ??= [0, 0, 0, 0];
		setVec4(this.lpLogRef, xLog, yLog, xRef, yRef);
	}

	/**
	 * @param {number} r
	 * @param {number} g
	 * @param {number} b
	 * @param {number} a
	 * @returns {void}
	 */
	lpSetColor(r, g, b, a) {
		if (
			this.lpColorSet &&
			this.lpColorR === r &&
			this.lpColorG === g &&
			this.lpColorB === b &&
			this.lpColorA === a
		) {
			return;
		}
		this.useLine();
		this.gl.uniform4f(this.lineLocs?.colorLoc ?? null, r, g, b, a);
		this.lpColorR = r;
		this.lpColorG = g;
		this.lpColorB = b;
		this.lpColorA = a;
		this.lpColorSet = true;
	}

	/**
	 * @param {number} a
	 * @param {number} b
	 * @returns {void}
	 */
	lpSetXScaleOff(a, b) {
		if (this.lpXScaleSet && this.lpXScaleA === a && this.lpXScaleB === b) return;
		this.useLine();
		this.gl.uniform2f(this.lineLocs?.xScaleOffLoc ?? null, a, b);
		this.lpXScaleA = a;
		this.lpXScaleB = b;
		this.lpXScaleSet = true;
	}

	/**
	 * @param {number} a
	 * @param {number} b
	 * @returns {void}
	 */
	lpSetYScaleOff(a, b) {
		if (this.lpYScaleSet && this.lpYScaleA === a && this.lpYScaleB === b) return;
		this.useLine();
		this.gl.uniform2f(this.lineLocs?.yScaleOffLoc ?? null, a, b);
		this.lpYScaleA = a;
		this.lpYScaleB = b;
		this.lpYScaleSet = true;
	}

	/**
	 * @param {number} w
	 * @param {number} h
	 * @returns {void}
	 */
	lpSetResolution(w, h) {
		if (this.lpResW === w && this.lpResH === h) return;
		this.useLine();
		this.gl.uniform2f(this.lineLocs?.resLoc ?? null, w, h);
		this.lpResW = w;
		this.lpResH = h;
	}

	/**
	 * @param {number} v
	 * @returns {void}
	 */
	lpSetWidth(v) {
		if (this.lpWidth === v) return;
		this.useLine();
		this.gl.uniform1f(this.lineLocs?.widthLoc ?? null, v);
		this.lpWidth = v;
	}

	/**
	 * Dash pattern in device px: (dashLen, gapLen); dashLen <= 0 draws solid.
	 * @param {number} dashLen
	 * @param {number} gapLen
	 * @returns {void}
	 */
	lpSetDash(dashLen, gapLen) {
		if (this.lpDashA === dashLen && this.lpDashB === gapLen) return;
		this.useLine();
		this.gl.uniform2f(this.lineLocs?.dashLoc ?? null, dashLen, gapLen);
		this.lpDashA = dashLen;
		this.lpDashB = gapLen;
	}

	/**
	 * Enable a vertex attribute array and pin its divisor (0 = per vertex,
	 * 1 = per instance). Divisor state outlives program switches, so every
	 * enable site declares the divisor it expects.
	 * @param {number} loc
	 * @returns {void}
	 */
	enableAttrib(loc, divisor = 0) {
		if (this.attribEnabled.get(loc) !== true) {
			this.gl.enableVertexAttribArray(loc);
			this.attribEnabled.set(loc, true);
			this.attribConst.delete(loc);
		}
		if (this.attribDivisor.get(loc) !== divisor) {
			this.gl.vertexAttribDivisor(loc, divisor);
			this.attribDivisor.set(loc, divisor);
		}
	}

	/**
	 * @param {number} loc
	 * @param {number} v
	 * @returns {void}
	 */
	disableAttribConst1(loc, v) {
		const key = `1:${v}`;
		if (this.attribEnabled.get(loc) !== false) {
			this.gl.disableVertexAttribArray(loc);
			this.attribEnabled.set(loc, false);
		}
		if (this.attribConst.get(loc) !== key) {
			this.gl.vertexAttrib1f(loc, v);
			this.attribConst.set(loc, key);
		}
	}

	/**
	 * @param {number} loc
	 * @param {number} x
	 * @param {number} y
	 * @returns {void}
	 */
	disableAttribConst2(loc, x, y) {
		const key = `2:${x},${y}`;
		if (this.attribEnabled.get(loc) !== false) {
			this.gl.disableVertexAttribArray(loc);
			this.attribEnabled.set(loc, false);
		}
		if (this.attribConst.get(loc) !== key) {
			this.gl.vertexAttrib2f(loc, x, y);
			this.attribConst.set(loc, key);
		}
	}
}

/**
 * @param {number[]} v
 * @param {number} a
 * @param {number} b
 * @param {number} c
 * @param {number} d
 */
const sameVec4 = (v, a, b, c, d) =>
	v[0] === a && v[1] === b && v[2] === c && v[3] === d;

/**
 * @param {number[]} v
 * @param {number} a
 * @param {number} b
 * @param {number} c
 * @param {number} d
 */
function setVec4(v, a, b, c, d) {
	v[0] = a;
	v[1] = b;
	v[2] = c;
	v[3] = d;
}

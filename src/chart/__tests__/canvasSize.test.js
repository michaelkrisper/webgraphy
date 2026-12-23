import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { sizeCanvasToViewport } from "../canvasSize.js";

/** Canvas stand-in that counts assignments: each one reallocates the buffer. */
function fakeCanvas(width = 0, height = 0) {
	let w = width;
	let h = height;
	const writes = { width: 0, height: 0 };
	const canvas = {
		get width() {
			return w;
		},
		set width(v) {
			writes.width++;
			w = v;
		},
		get height() {
			return h;
		},
		set height(v) {
			writes.height++;
			h = v;
		},
	};
	return { canvas: canvas, writes };
}

const vp = (v) => ({ width: 100, height: 50, dpr: 1, ...v });

describe("sizeCanvasToViewport", () => {
	it("scales the CSS size by the device pixel ratio", () => {
		const { canvas } = fakeCanvas();
		sizeCanvasToViewport(canvas, vp({ width: 101, height: 33, dpr: 1.5 }));
		assert.deepEqual([canvas.width, canvas.height], [152, 50]);
	});

	it("prefers exact device-pixel sizes when given", () => {
		const { canvas } = fakeCanvas();
		sizeCanvasToViewport(
			canvas,
			vp({ dpr: 1.5, pixelWidth: 151, pixelHeight: 74 }),
		);
		assert.deepEqual([canvas.width, canvas.height], [151, 74]);
	});

	it("never sizes below one pixel", () => {
		const { canvas } = fakeCanvas(5, 5);
		sizeCanvasToViewport(canvas, vp({ width: 0, height: 0, pixelWidth: 0 }));
		assert.deepEqual([canvas.width, canvas.height], [1, 1]);
	});

	it("does not touch an already correctly sized canvas", () => {
		const { canvas, writes } = fakeCanvas(200, 100);
		sizeCanvasToViewport(canvas, vp({ dpr: 2 }));
		assert.deepEqual(writes, { width: 0, height: 0 });
	});
});

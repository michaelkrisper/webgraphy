import { el } from "./dom.js";
import { plotSize } from "./plot.js";
import { watch } from "./view.js";

/**
 * A see-through canvas over the plot, for marks that follow the pointer.
 * `redraw` runs whenever its size, and with that its content, was reset.
 * @param {() => void} redraw
 */
export function overlayCanvas(redraw) {
	const canvas = el("canvas", { class: "chart-overlay" });
	const ctx = canvas.getContext("2d");
	let blank = true;
	const fit = () => {
		const { width, height, dpr } = plotSize.getState();
		canvas.width = width * dpr;
		canvas.height = height * dpr;
		blank = true;
	};
	fit();
	watch(
		plotSize,
		(s) => [s.width, s.height, s.dpr],
		() => {
			fit();
			redraw();
		},
	);

	return {
		canvas,
		/**
		 * Replaces the content, in CSS pixels. Touching the canvas at all makes
		 * the browser take it over anew, so an empty one is left alone.
		 * @param {((ctx: CanvasRenderingContext2D) => void) | null} draw
		 */
		paint(draw) {
			if (!ctx || (blank && !draw)) return;
			const { dpr } = plotSize.getState();
			ctx.clearRect(0, 0, canvas.width, canvas.height);
			blank = !draw;
			if (!draw) return;
			ctx.save();
			ctx.scale(dpr, dpr);
			draw(ctx);
			ctx.restore();
		},
	};
}

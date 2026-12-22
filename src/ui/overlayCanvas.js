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
	const fit = () => {
		const { width, height, dpr } = plotSize.getState();
		canvas.width = width * dpr;
		canvas.height = height * dpr;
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
	return canvas;
}

/**
 * WebGL context-loss wiring for the render worker's canvas.
 *
 * A GPU process crash, driver reset, or the browser evicting the context
 * under memory pressure fires `webglcontextlost`. Unless that event is
 * cancelled the context stays lost for good, so the plot would stay blank
 * until a reload; cancelling it asks the browser for `webglcontextrestored`,
 * after which every GPU object has to be rebuilt from scratch.
 * @typedef {object} ContextLossHandlers
 * @property {() => void} lost
 * @property {() => void} restored
 */

/**
 * Listen for loss/restore on a canvas; returns the unsubscribe function.
 * @param {OffscreenCanvas} canvas
 * @param {ContextLossHandlers} handlers
 * @returns {() => void}
 */
export function watchContextLoss(canvas, handlers) {
	/** @param {Event} ev */
	const onLost = (ev) => {
		ev.preventDefault();
		handlers.lost();
	};
	const onRestored = () => handlers.restored();
	canvas.addEventListener("webglcontextlost", onLost);
	canvas.addEventListener("webglcontextrestored", onRestored);
	return () => {
		canvas.removeEventListener("webglcontextlost", onLost);
		canvas.removeEventListener("webglcontextrestored", onRestored);
	};
}

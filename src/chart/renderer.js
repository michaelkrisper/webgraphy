// The page's side of the plot: hands the canvas to the render worker and tells
// it what to draw.

import { notify } from "../store/notificationStore.js";
import { displayLocale } from "../utils/displayFormat.js";
import { logger } from "../utils/logger.js";

/** @import { Frame, RenderRequest } from "../workers/render.worker.js" */
/** @import { RenderFailure, RenderSeries } from "./glRenderer.js" */
/** @import { SceneContext } from "./scene.js" */

// A number per column, so the worker can tell which one is meant.
/** @type {WeakMap<Float32Array, number>} */
const columnIds = new WeakMap();
let lastId = 0;

/**
 * @param {HTMLCanvasElement} canvas
 * @param {(failure: RenderFailure) => void} onFailure hears when nothing can
 *   be drawn
 */
export function createRenderer(canvas, onFailure) {
	const worker = new Worker(
		new URL("../workers/render.worker.js", import.meta.url),
		{ type: "module" },
	);
	let crashed = false;
	worker.onmessage = ({ data }) => onFailure(data);
	worker.onerror = (event) => {
		logger.error("Render worker error:", event.message ?? event);
		// Handled here: uncancelled, the error would also reach the window's
		// error handler and be reported a second time.
		event.preventDefault();
		if (crashed) return;
		crashed = true;
		notify({
			kind: "error",
			message:
				"The chart renderer hit an error. If the plot stops updating, reload to restart it.",
			action: { label: "Reload", onAction: () => location.reload() },
		});
	};

	/** @param {RenderRequest} request @param {Transferable[]} [transfer] */
	const send = (request, transfer = []) => worker.postMessage(request, transfer);

	const offscreen = canvas.transferControlToOffscreen();
	send({ type: "init", canvas: offscreen, locale: displayLocale() }, [
		offscreen,
	]);

	/** The columns the worker has. @type {Set<number>} */
	let sent = new Set();

	return {
		/** @param {SceneContext} context */
		setScene: (context) => send({ type: "scene", context }),

		/** @param {readonly RenderSeries[]} series */
		setSeries(series) {
			/** @type {Set<number>} */
			const needed = new Set();
			/** @type {Map<number, Float32Array>} */
			const columns = new Map();
			/** @param {Float32Array} data */
			const idOf = (data) => {
				const id = columnIds.get(data) ?? ++lastId;
				columnIds.set(data, id);
				needed.add(id);
				if (!sent.has(id)) columns.set(id, data);
				return id;
			};
			send({
				type: "series",
				series: series.map((s) => ({ ...s, x: idOf(s.x), y: idOf(s.y) })),
				columns,
			});
			// The worker forgets every other column.
			sent = needed;
		},

		/** @param {Frame} frame */
		draw: (frame) => send({ type: "frame", frame }),
	};
}

// The page's side of the plot renderer: hands the canvas to the render worker
// and tells it what to draw. All decimation, scene building and WebGL work
// happens there.

import { notify } from "../store/notificationStore.js";
import { displayLocale } from "../utils/displayFormat.js";
import { logger } from "../utils/logger.js";

/** @import { RenderWorkerRequest, RenderWorkerResponse, WorkerSeriesMsg } from "../workers/render.worker.js" */
/** @import { SceneContext } from "./frameScene.js" */
/** @import { RenderFailureListener } from "./renderFailure.js" */
/** @import { RenderAxis, RendererSeriesInput } from "./rendererCore.js" */

// A number per column array, so the worker can tell which one is meant.
/** @type {WeakMap<Float32Array, number>} */
const columnIds = new WeakMap();
let nextColumnId = 1;

/** @param {Float32Array} data */
function columnId(data) {
	const id = columnIds.get(data) ?? nextColumnId++;
	columnIds.set(data, id);
	return id;
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {RenderFailureListener} onFailure hears when nothing can be drawn
 */
export function createRenderer(canvas, onFailure) {
	const worker = new Worker(
		new URL("../workers/render.worker.js", import.meta.url),
		{ type: "module" },
	);
	let crashed = false;
	worker.onmessage = (
		/** @type {MessageEvent<RenderWorkerResponse>} */ { data },
	) => onFailure(data.reason);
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

	/**
	 * @param {RenderWorkerRequest} message
	 * @param {Transferable[]} [transfer]
	 */
	const post = (message, transfer = []) => worker.postMessage(message, transfer);

	const offscreen = canvas.transferControlToOffscreen();
	post({ t: "init", canvas: offscreen, locale: displayLocale() }, [offscreen]);

	/** The columns the worker holds. @type {Set<number>} */
	let held = new Set();

	return {
		/** @param {SceneContext} ctx */
		setScene: (ctx) => post({ t: "scene", ctx }),

		/** @param {readonly RendererSeriesInput[]} series */
		setSeries(series) {
			/** @type {Set<number>} */
			const needed = new Set();
			/** @param {Float32Array} data */
			const column = (data) => {
				const id = columnId(data);
				const isNew = !held.has(id) && !needed.has(id);
				needed.add(id);
				return { id, data: isNew ? data : undefined };
			};
			/** @type {WorkerSeriesMsg[]} */
			const list = series.map(({ xData, yData, ...rest }) => {
				const x = column(xData);
				const y = column(yData);
				return {
					...rest,
					xColId: x.id,
					yColId: y.id,
					xData: x.data,
					yData: y.data,
				};
			});
			// The worker drops every other column.
			held = needed;
			post({ t: "series", list });
		},

		/**
		 * @param {RenderAxis[]} xAxes
		 * @param {RenderAxis[]} yAxes
		 * @param {boolean} interacting draws coarser to keep up with the hand
		 * @param {string | null} highlight id of the series to emphasise
		 */
		draw: (xAxes, yAxes, interacting, highlight) =>
			post({ t: "frame", xAxes, yAxes, interacting, highlight }),
	};
}

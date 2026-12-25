// The worker that draws the plot. index.html names this module besides main.js,
// so that it runs, and the worker loads, while the page still gets its modules.

import { logger } from "../utils/logger.js";

export const renderWorker = new Worker(
	new URL("../workers/render.worker.js", import.meta.url),
	{ type: "module" },
);

/** Resolves at its first error, also at one from before anybody asks. */
export const renderWorkerFailed = new Promise((resolve) => {
	renderWorker.onerror = (event) => {
		logger.error("Render worker error:", event.message ?? event);
		// Handled here: uncancelled, the error would also reach the window's
		// error handler and be reported a second time.
		event.preventDefault();
		resolve(event);
	};
});

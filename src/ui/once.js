/**
 * Runs a job one at a time: asked for again before it is done (a double click,
 * a key pressed twice), it stays with the first.
 * @template {readonly unknown[]} A
 * @param {(...args: A) => Promise<unknown>} job
 * @returns {(...args: A) => Promise<void>}
 */
export function once(job) {
	let running = false;
	return async (...args) => {
		if (running) return;
		running = true;
		try {
			await job(...args);
		} finally {
			running = false;
		}
	};
}

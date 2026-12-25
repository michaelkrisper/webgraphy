// Functions that run in a worker: the page calls them by name and gets a promise
// for what they return or throw.

/** @typedef {Record<string, (...args: any[]) => unknown>} Functions */

/**
 * @template {Functions} F
 * @typedef {<K extends keyof F>(name: K, ...args: Parameters<F[K]>) => Promise<Awaited<ReturnType<F[K]>>>} Call
 */

/**
 * The memory of all columns in an answer, which is handed over, not copied.
 * @param {unknown} value
 * @returns {ArrayBufferLike[]}
 */
const buffersIn = (value) => {
	if (ArrayBuffer.isView(value)) return [value.buffer];
	if (typeof value !== "object" || value === null) return [];
	return Object.values(value).flatMap(buffersIn);
};

/**
 * In the worker: lets the page call `functions`.
 * @param {Functions} functions
 */
export function serve(functions) {
	globalThis.onmessage = async ({ data: { id, name, args } }) => {
		try {
			const result = await functions[name](...args);
			const transfer = /** @type {ArrayBuffer[]} */ (buffersIn(result));
			postMessage({ id, result }, { transfer });
		} catch (error) {
			postMessage({ id, error });
		}
	};
}

/**
 * On the page: calls into the worker at `url`, which starts with the first one.
 * When it crashes all calls under way fail, and the next one starts it anew.
 * @param {URL} url
 * @returns {Call<any>}
 */
export function connect(url) {
	/** @type {Worker | undefined} */
	let worker;
	/** @type {Map<number, PromiseWithResolvers<any>>} */
	const calls = new Map();
	let lastId = 0;

	function start() {
		const started = new Worker(url, { type: "module" });
		started.onmessage = ({ data: { id, result, error } }) => {
			const call = calls.get(id);
			calls.delete(id);
			if (error === undefined) call?.resolve(result);
			else call?.reject(error);
		};
		// An answer that cannot be read does not say whose it is, so that is no
		// better than a crash.
		started.onerror = started.onmessageerror = (
			/** @type {Event & { message?: string }} */ event,
		) => {
			// Uncancelled, it would also reach the window's error handler.
			event.preventDefault();
			if (worker !== started) return;
			started.terminate();
			worker = undefined;
			const error = new Error(event.message || "Worker error");
			for (const { reject } of calls.values()) reject(error);
			calls.clear();
		};
		return started;
	}

	return async (name, ...args) => {
		worker ??= start();
		const call = Promise.withResolvers();
		worker.postMessage({ id: ++lastId, name, args });
		calls.set(lastId, call);
		return call.promise;
	};
}

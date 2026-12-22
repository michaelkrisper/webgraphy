/**
 * @template Req
 * @template {{ id?: number }} Res
 * @template ParsedRes
 */
export class WorkerClient {
	/** @private @type {Worker | null} */
	worker = null;
	/** @private */
	nextId = 1;
	/**
	 * @private
	 * @type {Map<number, { resolve: (value: ParsedRes) => void; reject: (reason: unknown) => void }>}
	 */
	pending = new Map();

	/** @private @type {() => Worker} */
	workerFactory;
	/**
	 * @private
	 * @type {(data: Res, resolve: (value: ParsedRes) => void, reject: (reason: unknown) => void) => void}
	 */
	onMessage;

	/**
	 * @param {() => Worker} workerFactory
	 * @param {(data: Res, resolve: (value: ParsedRes) => void, reject: (reason: unknown) => void) => void} onMessage
	 */
	constructor(workerFactory, onMessage) {
		this.workerFactory = workerFactory;
		this.onMessage = onMessage;
	}

	/**
	 * @private
	 * @param {Error} err
	 */
	rejectAll(err) {
		const entries = [...this.pending.values()];
		this.pending.clear();
		for (const entry of entries) entry.reject(err);
	}

	/**
	 * @private
	 * @returns {Worker}
	 */
	ensureWorker() {
		if (this.worker) return this.worker;
		const worker = this.workerFactory();
		worker.onmessage = (/** @type {MessageEvent<Res>} */ ev) => {
			const data = ev.data;
			if (data.id === undefined) return;
			const entry = this.pending.get(data.id);
			if (!entry) return;
			this.pending.delete(data.id);
			this.onMessage(data, entry.resolve, entry.reject);
		};
		// An undeserialisable reply carries no id, so we cannot tell whose it was;
		// failing every in-flight request beats leaving one hanging forever.
		worker.onmessageerror = () => {
			this.rejectAll(new Error("Could not read the worker's response"));
		};
		// A crash loses all in-flight work and any state the worker held; drop it
		// so the next request lazily starts a fresh one.
		worker.onerror = (ev) => {
			// Handled here, by failing the requests: uncancelled, the error would
			// also reach the window's error handler and be toasted a second time.
			if (ev instanceof Event) ev.preventDefault();
			const err =
				ev instanceof Error ? ev : new Error(ev.message || "Worker error");
			worker.terminate();
			if (this.worker === worker) this.worker = null;
			this.rejectAll(err);
		};
		this.worker = worker;
		return worker;
	}

	/**
	 * @param {(id: number) => Req} createPayload
	 * @param {Transferable[]} [transfer]
	 * @returns {Promise<ParsedRes>}
	 */
	request(createPayload, transfer) {
		const id = this.nextId++;
		return /** @type {Promise<ParsedRes>} */ (
			new Promise((resolve, reject) => {
				try {
					const w = this.ensureWorker();
					this.pending.set(id, { resolve, reject });
					const req = createPayload(id);
					if (transfer) {
						w.postMessage(req, transfer);
					} else {
						w.postMessage(req);
					}
				} catch (err) {
					// e.g. DataCloneError for a detached buffer: nothing was sent, so no
					// reply will ever settle this entry.
					this.pending.delete(id);
					reject(err);
				}
			})
		);
	}
}

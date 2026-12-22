// The few IndexedDB operations persistence.js needs, as promises.

/**
 * @typedef {object} Database
 * @property {DOMStringList} objectStoreNames
 * @property {(name: string, options?: IDBObjectStoreParameters) => IDBObjectStore} createObjectStore
 * @property {() => void} close
 * @property {(store: string, key: IDBValidKey) => Promise<unknown>} get
 * @property {(store: string) => Promise<unknown[]>} getAll
 * @property {(store: string, value: unknown, key?: IDBValidKey) => Promise<void>} put
 * @property {(store: string, key: IDBValidKey) => Promise<void>} delete
 */

/**
 * @typedef {object} OpenCallbacks
 * @property {(db: IDBDatabase) => void} upgrade Creates the object stores; runs inside the version-change transaction.
 * @property {() => void} blocked Another tab holds an older version open and keeps this open waiting.
 * @property {(db: IDBDatabase) => void} blocking This connection keeps another tab's upgrade or deletion waiting.
 * @property {() => void} terminated The browser closed the connection on its own.
 */

/**
 * @template T
 * @param {IDBRequest<T>} request
 * @returns {Promise<T>}
 */
function settled(request) {
	return new Promise((resolve, reject) => {
		request.addEventListener("success", () => resolve(request.result));
		request.addEventListener("error", () => reject(request.error));
	});
}

/**
 * @param {IDBDatabase} db
 * @returns {Database}
 */
function wrap(db) {
	/**
	 * @template T
	 * @param {string} store
	 * @param {(s: IDBObjectStore) => IDBRequest<T>} run
	 * @returns {Promise<T>}
	 */
	const read = (store, run) =>
		settled(run(db.transaction(store).objectStore(store)));

	// Resolves once the transaction is complete, not when the request succeeds:
	// a full disk only shows when the transaction commits.
	/**
	 * @param {string} store
	 * @param {(s: IDBObjectStore) => IDBRequest} run
	 * @returns {Promise<void>}
	 */
	const write = (store, run) =>
		new Promise((resolve, reject) => {
			const tx = db.transaction(store, "readwrite");
			const request = run(tx.objectStore(store));
			tx.addEventListener("complete", () => resolve());
			tx.addEventListener("abort", () =>
				reject(
					request.readyState === "done" && request.error
						? request.error
						: (tx.error ?? new DOMException("Aborted", "AbortError")),
				),
			);
		});

	return {
		objectStoreNames: db.objectStoreNames,
		createObjectStore: (name, options) => db.createObjectStore(name, options),
		close: () => db.close(),
		get: (store, key) => read(store, (s) => s.get(key)),
		getAll: (store) => read(store, (s) => s.getAll()),
		put: async (store, value, key) => write(store, (s) => s.put(value, key)),
		delete: async (store, key) => write(store, (s) => s.delete(key)),
	};
}

/**
 * @param {string} name
 * @param {number} version
 * @param {OpenCallbacks} callbacks
 * @returns {Promise<Database>}
 */
export async function openDB(name, version, callbacks) {
	const request = indexedDB.open(name, version);
	request.addEventListener("upgradeneeded", () =>
		callbacks.upgrade(request.result),
	);
	request.addEventListener("blocked", () => callbacks.blocked());
	const db = await settled(request);
	db.addEventListener("versionchange", () => callbacks.blocking(db));
	db.addEventListener("close", () => callbacks.terminated());
	return wrap(db);
}

/**
 * @param {string} name
 * @param {() => void} blocked
 * @returns {Promise<void>}
 */
export async function deleteDB(name, blocked) {
	const request = indexedDB.deleteDatabase(name);
	request.addEventListener("blocked", () => blocked());
	await settled(request);
}

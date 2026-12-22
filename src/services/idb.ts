// The few IndexedDB operations persistence.ts needs, as promises.

export interface Database {
	readonly objectStoreNames: DOMStringList;
	createObjectStore(
		name: string,
		options?: IDBObjectStoreParameters,
	): IDBObjectStore;
	close(): void;
	get(store: string, key: IDBValidKey): Promise<unknown>;
	getAll(store: string): Promise<unknown[]>;
	put(store: string, value: unknown, key?: IDBValidKey): Promise<void>;
	delete(store: string, key: IDBValidKey): Promise<void>;
}

interface OpenCallbacks {
	/** Creates the object stores; runs inside the version-change transaction. */
	upgrade: (db: IDBDatabase) => void;
	/** Another tab holds an older version open and keeps this open waiting. */
	blocked: () => void;
	/** This connection keeps another tab's upgrade or deletion waiting. */
	blocking: (db: IDBDatabase) => void;
	/** The browser closed the connection on its own. */
	terminated: () => void;
}

function settled<T>(request: IDBRequest<T>): Promise<T> {
	return new Promise((resolve, reject) => {
		request.addEventListener("success", () => resolve(request.result));
		request.addEventListener("error", () => reject(request.error));
	});
}

function wrap(db: IDBDatabase): Database {
	const read = <T>(
		store: string,
		run: (s: IDBObjectStore) => IDBRequest<T>,
	): Promise<T> => settled(run(db.transaction(store).objectStore(store)));

	// Resolves once the transaction is complete, not when the request succeeds:
	// a full disk only shows when the transaction commits.
	const write = (
		store: string,
		run: (s: IDBObjectStore) => IDBRequest,
	): Promise<void> =>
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

export async function openDB(
	name: string,
	version: number,
	callbacks: OpenCallbacks,
): Promise<Database> {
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

export async function deleteDB(
	name: string,
	blocked: () => void,
): Promise<void> {
	const request = indexedDB.deleteDatabase(name);
	request.addEventListener("blocked", () => blocked());
	await settled(request);
}

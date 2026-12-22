import { dismissNotification, notify } from "../store/notificationStore.js";
/** @import { AxisScale } from "../utils/axisScale.js" */
import { logger } from "../utils/logger.js";
import { markErrorReported } from "./globalErrors.js";
import { deleteDB, openDB } from "./idb.js";
/** @import { Database } from "./idb.js" */
import {
	ConfigSchema,
	LegacyAppStateSchema,
	parseViewport,
} from "./persistenceSchemas.js";

const DB_NAME = "webgraphy-db";
const DATASET_STORE = "datasets";
const APP_STATE_STORE = "app_state";
const VIEWPORT_KEY = "webgraphy-viewport";
const CONFIG_KEY = "webgraphy-config";
const LEGACY_KEY = "webgraphy-state";
const VERSION = 2;
const WRITER_LOCK = "webgraphy-writer";
// How long a starting tab waits for the writer lock before it runs read-only.
const WRITER_LOCK_WAIT_MS = 1500;
const LOCAL_STORAGE_PREFIX = "webgraphy-";
// Keys WebGraphy writes without the prefix.
const LOCAL_STORAGE_KEYS = ["theme"];

/**
 * @typedef {object} DataColumn
 * @property {boolean} isFloat64
 * @property {number} refPoint
 * @property {{ min: number; max: number }} bounds
 * @property {Float32Array} data
 * @property {string} [formula]
 * @property {string[]} [categoryLabels]
 */

/**
 * @typedef {object} Dataset
 * @property {string} id
 * @property {string} name
 * @property {string[]} columns
 * @property {DataColumn[]} data
 * @property {number} rowCount
 * @property {string} xAxisColumn
 * @property {string} xAxisId
 * @property {true} [demo] Generated sample data; the first import replaces it.
 */

/**
 * Dataset shape as emitted by the parser: the x-axis column and axis slot are
 * resolved later by the store (`addDataset`), so both are absent/optional here.
 * @typedef {Omit<Dataset, "xAxisId" | "xAxisColumn"> & { xAxisColumn?: string }} ParsedDataset
 */

/**
 * @typedef {object} XAxisConfig
 * @property {string} id
 * @property {string} name
 * @property {number} min
 * @property {number} max
 * @property {boolean} showGrid
 * @property {"date" | "numeric" | "categorical"} xMode
 * @property {AxisScale} [scale] Absent means linear (configs created before log axes existed).
 */

/**
 * @typedef {object} YAxisConfig
 * @property {string} id
 * @property {string} name
 * @property {number} min
 * @property {number} max
 * @property {"left" | "right"} position
 * @property {string} color
 * @property {boolean} showGrid
 * @property {AxisScale} [scale] Absent means linear (configs created before log axes existed).
 * @property {string} [title] Custom title; absent means the joined names of the axis' series.
 */

/**
 * @typedef {object} SeriesConfig
 * @property {string} id
 * @property {string} sourceId
 * @property {string} name
 * @property {string} yColumn
 * @property {string} yAxisId
 * @property {"circle" | "square" | "cross" | "none"} pointStyle
 * @property {string} pointColor
 * @property {"solid" | "dashed" | "dotted" | "none"} lineStyle
 * @property {string} lineColor
 * @property {number} [lineWidth] CSS px; absent means 1 (configs created before widths existed).
 * @property {boolean} [hidden]
 */

/**
 * @typedef {object} ViewportState
 * @property {XAxisConfig[]} xAxes
 * @property {YAxisConfig[]} yAxes
 */

/**
 * @typedef {object} ConfigState
 * @property {SeriesConfig[]} series
 * @property {boolean} legendVisible
 * @property {boolean} crosshairVisible
 */

/** @typedef {ViewportState & ConfigState} AppState */

// The promise (not the handle) is cached so concurrent callers share one
// connection; a failed open is not cached, so the next call retries.
/** @type {Promise<Database> | null} */
let dbPromise = null;
// Off once loading failed (writing would clobber data we could not read),
// another tab upgraded the schema under us, or another tab is the writer.
let writesEnabled = true;
// Pending while this tab asks for the writer lock: writes wait for the
// answer, so the first save after loading cannot slip in before it.
/** @type {Promise<void> | null} */
let writerLockPending = null;

/** @returns {Promise<Database>} */
function openConnection() {
	/** @type {Promise<Database>} */
	const opening = openDB(DB_NAME, VERSION, {
		upgrade(db) {
			if (!db.objectStoreNames.contains(DATASET_STORE)) {
				db.createObjectStore(DATASET_STORE, { keyPath: "id" });
			}
			if (!db.objectStoreNames.contains(APP_STATE_STORE)) {
				db.createObjectStore(APP_STATE_STORE);
			}
		},
		blocked() {
			// An older build in another tab still holds the database open.
			notify({
				kind: "info",
				message:
					"WebGraphy is open in another tab — close it to finish loading your saved data.",
			});
		},
		blocking(db) {
			// A newer build in another tab wants to upgrade: let it, and stop
			// writing with a schema that is about to be outdated.
			writesEnabled = false;
			if (dbPromise === opening) dbPromise = null;
			db.close();
			notify({
				kind: "info",
				message: "WebGraphy was updated in another tab — reload to continue.",
				action: { label: "Reload", onAction: () => location.reload() },
				durationMs: Infinity,
			});
		},
		terminated() {
			// The browser closed the connection abnormally (e.g. storage cleared).
			if (dbPromise === opening) dbPromise = null;
		},
	});
	return opening;
}

/** @returns {Promise<Database>} */
function getDB() {
	if (!dbPromise) {
		const opening = openConnection();
		dbPromise = opening;
		opening.catch(() => {
			if (dbPromise === opening) dbPromise = null;
		});
	}
	return dbPromise;
}

/**
 * @param {unknown} error
 * @returns {boolean}
 */
function isQuotaError(error) {
	const name = /** @type {{ name?: unknown } | null} */ (error)?.name;
	return name === "QuotaExceededError" || name === "NS_ERROR_DOM_QUOTA_REACHED";
}

// Messages are stable per target so the toast store collapses repeats of a
// failing save into one toast.
/**
 * @param {string} name
 * @param {unknown} error
 * @returns {void}
 */
function reportDatasetSaveError(name, error) {
	markErrorReported(error);
	notify({
		kind: "error",
		message: isQuotaError(error)
			? `Browser storage is full — dataset "${name}" was not saved. Free space or remove datasets.`
			: `Could not save dataset "${name}" to browser storage.`,
	});
}

/**
 * @param {unknown} error
 * @returns {void}
 */
function reportStateSaveError(error) {
	markErrorReported(error);
	notify({
		kind: "error",
		message: isQuotaError(error)
			? "Browser storage is full — chart settings were not saved. Free space or remove datasets."
			: "Could not save chart settings to browser storage.",
	});
}

/** @type {Set<() => void>} */
const storageListeners = new Set();

/**
 * Subscribes to dataset writes/deletes (for the storage readout); returns the unsubscribe.
 * @param {() => void} listener
 * @returns {() => void}
 */
export function onStorageChange(listener) {
	storageListeners.add(listener);
	return () => {
		storageListeners.delete(listener);
	};
}

/** @returns {void} */
function emitStorageChange() {
	for (const l of storageListeners) l();
}

let persistRequested = false;

/**
 * Asks once per session for persistent storage so the browser does not evict
 * the user's datasets under storage pressure. A denial is final — no re-asking.
 * @returns {void}
 */
function requestPersistentStorage() {
	if (persistRequested) return;
	persistRequested = true;
	const storage = globalThis.navigator?.storage;
	if (typeof storage?.persist !== "function") return;
	storage.persist().then(emitStorageChange, () => {});
}

/**
 * @typedef {object} StorageInfo
 * @property {number} usage
 * @property {number} quota
 * @property {boolean} persisted
 */

/**
 * @param {Dataset} dataset
 * @returns {Dataset}
 */
function fixDatasetTypes(dataset) {
	if (!dataset.data || !Array.isArray(dataset.data)) return dataset;

	const data = dataset.data;
	for (let i = 0; i < data.length; i++) {
		const col = data[i];
		if (!col.bounds) col.bounds = { min: 0, max: 0 };
		if (!(col.data instanceof Float32Array)) {
			col.data =
				col.data && typeof col.data === "object"
					? new Float32Array(/** @type {number[]} */ (Object.values(col.data)))
					: new Float32Array(0);
		}
		if (col.refPoint === undefined) col.refPoint = 0;
	}
	if (dataset.xAxisColumn === undefined) {
		const potentialX =
			dataset.columns.find((c) => {
				const lower = c.toLowerCase();
				return lower.includes("time") || lower.includes("date");
			}) || dataset.columns[0];
		dataset.xAxisColumn = potentialX;
	}
	if (dataset.xAxisId === undefined) dataset.xAxisId = "axis-1";
	return dataset;
}

const DATASET_DEBOUNCE_MS = 300;
/** @type {Map<string, Dataset>} */
const pendingDatasets = new Map();
/** @type {Map<string, ReturnType<typeof setTimeout>>} */
const datasetTimers = new Map();

/**
 * @param {string} key
 * @param {unknown} state
 * @param {string} label
 * @returns {Promise<void>}
 */
async function putAppState(key, state, label) {
	if (writerLockPending) await writerLockPending;
	if (!writesEnabled) return;
	try {
		const db = await getDB();
		await db.put(APP_STATE_STORE, state, key);
	} catch (error) {
		logger.error("Failed to save state", { label, error });
		reportStateSaveError(error);
	}
}

/**
 * Writes one dataset in its own transaction; returns whether it persisted.
 * @param {Dataset} ds
 * @param {string} label
 * @returns {Promise<boolean>}
 */
async function writeDataset(ds, label) {
	if (writerLockPending) await writerLockPending;
	if (!writesEnabled) return false;
	try {
		const db = await getDB();
		await db.put(DATASET_STORE, ds);
		requestPersistentStorage();
		return true;
	} catch (e) {
		logger.error(label, { error: e });
		reportDatasetSaveError(ds.name, e);
		return false;
	}
}

/**
 * @param {string} id
 * @returns {Promise<void>}
 */
async function flushDataset(id) {
	const ds = pendingDatasets.get(id);
	datasetTimers.delete(id);
	pendingDatasets.delete(id);
	if (!ds) return;
	if (await writeDataset(ds, "saveDataset failed")) emitStorageChange();
}

export const persistence = {
	/**
	 * Stops all writes for the rest of the session. Used when saved data could
	 * not be loaded, so the fallback demo session cannot overwrite it.
	 * @returns {void}
	 */
	disable() {
		writesEnabled = false;
	},
	/** @returns {boolean} */
	isEnabled() {
		return writesEnabled;
	},
	/** @returns {Promise<StorageInfo | null>} */
	async getStorageInfo() {
		const storage = globalThis.navigator?.storage;
		if (typeof storage?.estimate !== "function") return null;
		try {
			const [{ usage = 0, quota = 0 }, persisted] = await Promise.all([
				storage.estimate(),
				typeof storage.persisted === "function"
					? storage.persisted()
					: Promise.resolve(false),
			]);
			return { usage, quota, persisted };
		} catch {
			return null;
		}
	},
	/**
	 * @param {Dataset} dataset
	 * @returns {Promise<void>}
	 */
	async saveDataset(dataset) {
		if (!writesEnabled) return;
		pendingDatasets.set(dataset.id, dataset);
		const existing = datasetTimers.get(dataset.id);
		if (existing) clearTimeout(existing);
		datasetTimers.set(
			dataset.id,
			setTimeout(() => flushDataset(dataset.id), DATASET_DEBOUNCE_MS),
		);
	},
	/** @returns {Promise<void>} */
	async flushAll() {
		const ids = [...datasetTimers.keys()];
		if (ids.length === 0) return;

		/** @type {Dataset[]} */
		const datasetsToSave = [];
		for (const id of ids) {
			const t = datasetTimers.get(id);
			if (t) clearTimeout(t);
			datasetTimers.delete(id);

			const ds = pendingDatasets.get(id);
			pendingDatasets.delete(id);
			if (ds) datasetsToSave.push(ds);
		}

		if (datasetsToSave.length === 0) return;

		// One transaction per dataset: a shared one would abort every write
		// when a single dataset exceeds the quota.
		const results = await Promise.all(
			datasetsToSave.map((ds) => writeDataset(ds, "flushAll failed")),
		);
		if (results.some(Boolean)) emitStorageChange();
	},
	/**
	 * @param {string} id
	 * @returns {Promise<Dataset | undefined>}
	 */
	async loadDataset(id) {
		const db = await getDB();
		const ds = await db.get(DATASET_STORE, id);
		return ds ? fixDatasetTypes(/** @type {Dataset} */ (ds)) : undefined;
	},
	/** @returns {Promise<Dataset[]>} */
	async getAllDatasets() {
		const db = await getDB();
		const all = await db.getAll(DATASET_STORE);
		return /** @type {Dataset[]} */ (all).map(fixDatasetTypes);
	},
	/**
	 * @param {string} id
	 * @returns {Promise<void>}
	 */
	async deleteDataset(id) {
		const timer = datasetTimers.get(id);
		if (timer) clearTimeout(timer);
		datasetTimers.delete(id);
		pendingDatasets.delete(id);
		if (writerLockPending) await writerLockPending;
		if (!writesEnabled) return;
		// Callers fire and forget, so a failure must not escape as an unhandled
		// rejection.
		try {
			const db = await getDB();
			await db.delete(DATASET_STORE, id);
		} catch (error) {
			logger.error("deleteDataset failed", { id, error });
			markErrorReported(error);
			notify({
				kind: "error",
				message:
					"Could not remove a dataset from browser storage — it may reappear after a reload.",
			});
			return;
		}
		emitStorageChange();
	},
	/**
	 * @param {ViewportState} state
	 * @returns {Promise<void>}
	 */
	saveViewport(state) {
		return putAppState(VIEWPORT_KEY, state, "viewport");
	},
	/**
	 * @param {ConfigState} state
	 * @returns {Promise<void>}
	 */
	saveConfig(state) {
		return putAppState(CONFIG_KEY, state, "config");
	},
	/**
	 * @param {AppState} state
	 * @returns {Promise<void>}
	 */
	async saveAppState(state) {
		await Promise.all([
			persistence.saveViewport({ xAxes: state.xAxes, yAxes: state.yAxes }),
			persistence.saveConfig({
				series: state.series,
				legendVisible: state.legendVisible,
				crosshairVisible: state.crosshairVisible,
			}),
		]);
	},
	/**
	 * Resolves `null` for absent or invalid state, but rejects when storage
	 * itself cannot be read — the caller must then not fall back to demo data
	 * that would overwrite what is still on disk.
	 * @returns {Promise<AppState | null>}
	 */
	async loadAppState() {
		/** @type {Database} */
		let db;
		/** @type {unknown} */
		let vRaw;
		/** @type {unknown} */
		let cRaw;
		/** @type {unknown} */
		let legacy;
		try {
			db = await getDB();
			[vRaw, cRaw, legacy] = await Promise.all([
				db.get(APP_STATE_STORE, VIEWPORT_KEY),
				db.get(APP_STATE_STORE, CONFIG_KEY),
				db.get(APP_STATE_STORE, LEGACY_KEY),
			]);
		} catch (error) {
			logger.error("Failed to load state", { error });
			throw error;
		}
		if (!(vRaw && cRaw) && !legacy) return null;
		if (vRaw && cRaw) {
			const c = ConfigSchema.safeParse(cRaw);
			if (c.success) return { ...parseViewport(vRaw), ...c.data };
			logger.error("Invalid split state", { error: c.error });
			return null;
		}
		if (legacy) {
			const parsed = LegacyAppStateSchema.safeParse(legacy);
			if (parsed.success) {
				/** @type {AppState} */
				const migrated = {
					...parsed.data,
					legendVisible: true,
					crosshairVisible: true,
				};
				try {
					await persistence.saveAppState(migrated);
					// Only once the migrated copy was written, never from a
					// read-only tab.
					if (writesEnabled) await db.delete(APP_STATE_STORE, LEGACY_KEY);
				} catch (error) {
					logger.error("Failed to migrate legacy state", { error });
				}
				return migrated;
			}
			logger.error("Invalid legacy state", { error: parsed.error });
		}
		return null;
	},
	/** @returns {Promise<void>} */
	async clearAppState() {
		if (writerLockPending) await writerLockPending;
		if (!writesEnabled) return;
		try {
			const db = await getDB();
			await Promise.all([
				db.delete(APP_STATE_STORE, VIEWPORT_KEY),
				db.delete(APP_STATE_STORE, CONFIG_KEY),
				db.delete(APP_STATE_STORE, LEGACY_KEY),
			]);
		} catch (error) {
			logger.error("Failed to clear state", { error });
		}
	},
	/**
	 * Deletes everything WebGraphy keeps in this browser — the IndexedDB
	 * database and its localStorage keys — as the way out of a crash caused
	 * by saved state. Writes stay off so nothing recreates the database
	 * before the caller reloads. `onBlocked` fires while another tab still
	 * holds the database open; rejects if the database could not be deleted.
	 * @param {() => void} [onBlocked]
	 * @returns {Promise<void>}
	 */
	async resetAll(onBlocked) {
		writesEnabled = false;
		for (const t of datasetTimers.values()) clearTimeout(t);
		datasetTimers.clear();
		pendingDatasets.clear();
		clearLocalStorage();
		const opening = dbPromise;
		dbPromise = null;
		if (opening) {
			// Our own open connection would block the deletion.
			try {
				(await opening).close();
			} catch {
				// Never opened: nothing to close.
			}
		}
		await deleteDB(DB_NAME, () => onBlocked?.());
	},
};

/** @returns {void} */
function clearLocalStorage() {
	try {
		const storage = globalThis.localStorage;
		/** @type {string[]} */
		const ours = [];
		for (let i = 0; i < storage.length; i++) {
			const key = storage.key(i);
			if (
				key &&
				(key.startsWith(LOCAL_STORAGE_PREFIX) || LOCAL_STORAGE_KEYS.includes(key))
			) {
				ours.push(key);
			}
		}
		for (const key of ours) storage.removeItem(key);
	} catch {
		// Storage blocked: then nothing of ours is in it either.
	}
}

/**
 * One tab writes at a time, or two tabs overwrite each other's saved state.
 * A starting tab waits briefly for the exclusive writer lock, then holds it
 * for its lifetime (the browser releases it when the tab goes away). It waits
 * rather than asking `ifAvailable`: on a reload the old page lets go of the
 * lock only about when the new one asks, and the new one must win it back.
 * A tab that does not get it in time still loads what was saved but runs
 * read-only (see `runReadOnly`).
 * @param {LockManager} locks
 * @returns {void}
 */
function claimWriterLock(locks) {
	const timeout = new AbortController();
	const timer = setTimeout(() => timeout.abort(), WRITER_LOCK_WAIT_MS);
	/** @type {Promise<void>} */
	const decided = new Promise((resolve) => {
		locks
			.request(WRITER_LOCK, { signal: timeout.signal }, () => {
				clearTimeout(timer);
				resolve();
				return /** @type {Promise<never>} */ (new Promise(() => {}));
			})
			.catch((/** @type {unknown} */ error) => {
				clearTimeout(timer);
				if (timeout.signal.aborted) {
					runReadOnly(locks);
				} else {
					// E.g. a SecurityError in an opaque origin: write as before.
					logger.error("Writer lock unavailable", { error });
				}
				resolve();
			});
	});
	writerLockPending = decided.then(() => {
		writerLockPending = null;
	});
}

/**
 * Another tab writes. This one queues for the lock only to learn when that
 * tab is gone, and lets go of it as soon as it gets it: kept, the lock would
 * shut out the writer's own reload (and with more tabs pass between read-only
 * ones). The reload offer waits until a reloading writer has had the time to
 * claim the lock back, so it only comes when the writer is really gone.
 * @param {LockManager} locks
 * @returns {void}
 */
function runReadOnly(locks) {
	persistence.disable();
	const readOnly = notify({
		kind: "info",
		message:
			"WebGraphy is open in another tab. Changes in this tab are not saved.",
		durationMs: Infinity,
	});
	const offerReload = () => {
		dismissNotification(readOnly);
		notify({
			kind: "info",
			message: "WebGraphy was closed in the other tab.",
			action: { label: "Reload to edit here", onAction: () => location.reload() },
			durationMs: Infinity,
		});
	};
	/** @returns {void} */
	const awaitWriterGone = () => {
		locks
			.request(WRITER_LOCK, () => {
				setTimeout(() => {
					locks
						.request(WRITER_LOCK, { ifAvailable: true }, (lock) => {
							if (lock) offerReload();
							else awaitWriterGone();
						})
						.catch(() => {});
				}, WRITER_LOCK_WAIT_MS);
			})
			.catch(() => {});
	};
	awaitWriterGone();
}

if (typeof window !== "undefined") {
	const locks = /** @type {LockManager | undefined} */ (
		globalThis.navigator?.locks
	);
	if (locks) claimWriterLock(locks);

	// "hidden" fires before unload and still allows async IndexedDB writes to
	// run, which beforeunload does not reliably guarantee.
	document.addEventListener("visibilitychange", () => {
		if (document.visibilityState === "hidden") persistence.flushAll();
	});
	window.addEventListener("beforeunload", () => {
		persistence.flushAll();
	});
}

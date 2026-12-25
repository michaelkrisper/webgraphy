import { persistence } from "../services/persistence.js";
/** @import { Store } from "./createStore.js" */
/** @import { GraphState, Workspace } from "./graphStore.js" */

const PAUSE_MS = 250;
// Not in the middle of drawing what has just changed.
const whenIdle =
	globalThis.requestIdleCallback ??
	((/** @type {() => void} */ callback) => setTimeout(callback, 0));

/**
 * Keeps the browser's storage like the store: a moment after a change it
 * writes whatever is no longer the same object as when it was last written.
 * @param {Store<GraphState>} store
 */
export function createAutosave(store) {
	/** What the storage has, as far as known. @type {Partial<Workspace>} */
	let saved = {};
	/** @type {ReturnType<typeof setTimeout> | undefined} */
	let timer;
	/** @type {Promise<unknown>} */
	let writing = Promise.resolve();

	/**
	 * Saves now. Resolves once all of it is written, also what was already on
	 * its way.
	 * @returns {Promise<unknown>}
	 */
	function save() {
		clearTimeout(timer);
		timer = undefined;
		const state = store.getState();
		// Until then the store does not have what is saved.
		if (!state.isLoaded) return writing;
		const before = saved;
		saved = state;

		const { datasets, xAxes, yAxes, series, legendVisible, crosshairVisible } =
			state;
		const writes = [writing];
		for (const dataset of datasets)
			if (!before.datasets?.includes(dataset))
				writes.push(persistence.saveDataset(dataset));
		for (const { id } of before.datasets ?? [])
			if (!datasets.some((dataset) => dataset.id === id))
				writes.push(persistence.deleteDataset(id));
		if (xAxes !== before.xAxes || yAxes !== before.yAxes)
			writes.push(persistence.saveViewport({ xAxes, yAxes }));
		if (
			series !== before.series ||
			legendVisible !== before.legendVisible ||
			crosshairVisible !== before.crosshairVisible
		)
			writes.push(
				persistence.saveConfig({ series, legendVisible, crosshairVisible }),
			);
		writing = Promise.all(writes);
		return writing;
	}

	store.subscribe(() => {
		timer ??= setTimeout(() => whenIdle(() => void save()), PAUSE_MS);
	});

	return {
		save,
		/**
		 * Tells what the store got from the storage just now.
		 * @param {Partial<Workspace>} loaded
		 */
		markSaved(loaded) {
			saved = loaded;
		},
	};
}

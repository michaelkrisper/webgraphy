/**
 * @template S
 * @typedef {(state: S, previous: S) => void} Listener
 */

/**
 * @template S
 * @typedef {object} Store
 * @property {() => S} getState
 * @property {(partial: Partial<S> | ((state: S) => Partial<S>)) => void} setState Merges a partial state (or the result of an updater) into the state.
 * @property {(listener: Listener<S>) => () => void} subscribe Calls `listener` after every change; returns the unsubscribe function.
 */

/**
 * @template S
 * @typedef {(set: Store<S>["setState"], get: Store<S>["getState"]) => S} StoreInitializer
 */

/**
 * @template {object} S
 * @param {StoreInitializer<S>} init
 * @returns {Store<S>}
 */
export function createStore(init) {
	/** @type {S} */
	let state;
	/** @type {Set<Listener<S>>} */
	const listeners = new Set();
	/** @type {Store<S>} */
	const store = {
		getState: () => state,
		setState: (partial) => {
			const next = typeof partial === "function" ? partial(state) : partial;
			// An updater returning the state itself means "nothing changed".
			if (Object.is(next, state)) return;
			const previous = state;
			state = { ...state, ...next };
			for (const listener of listeners) listener(state, previous);
		},
		subscribe: (listener) => {
			listeners.add(listener);
			return () => void listeners.delete(listener);
		},
	};
	state = init(store.setState, store.getState);
	return store;
}

type Listener<S> = (state: S, previous: S) => void;

export interface Store<S> {
	getState: () => S;
	/** Merges a partial state (or the result of an updater) into the state. */
	setState: (partial: Partial<S> | ((state: S) => Partial<S>)) => void;
	/** Calls `listener` after every change; returns the unsubscribe function. */
	subscribe: (listener: Listener<S>) => () => void;
}

export type StoreInitializer<S> = (
	set: Store<S>["setState"],
	get: Store<S>["getState"],
) => S;

export function createStore<S extends object>(
	init: StoreInitializer<S>,
): Store<S> {
	let state: S;
	const listeners = new Set<Listener<S>>();
	const store: Store<S> = {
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

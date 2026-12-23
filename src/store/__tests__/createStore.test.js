import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

import { createStore } from "../createStore.js";

const counter = (set) => ({
	count: 0,
	label: "a",
	increment: () => set((s) => ({ count: s.count + 1 })),
});

describe("createStore", () => {
	it("merges partial states and hands listeners old and new", () => {
		const store = createStore(counter);
		const listener = mock.fn();
		const before = store.getState();
		store.subscribe(listener);
		store.getState().increment();
		assert.partialDeepStrictEqual(store.getState(), { count: 1, label: "a" });
		assert.equal(before.count, 0);
		assert.deepEqual(
			listener.mock.calls.map((call) => call.arguments),
			[[store.getState(), before]],
		);
	});

	it("stays silent when an updater returns the state itself", () => {
		const store = createStore(counter);
		const listener = mock.fn();
		store.subscribe(listener);
		store.setState((s) => s);
		assert.equal(listener.mock.callCount(), 0);
	});

	it("stops calling a listener once unsubscribed", () => {
		const store = createStore(counter);
		const listener = mock.fn();
		store.subscribe(listener)();
		store.setState({ count: 5 });
		assert.equal(listener.mock.callCount(), 0);
	});
});

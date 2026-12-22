import { act, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { create, createStore } from "../createStore";

interface Counter {
	count: number;
	label: string;
	increment: () => void;
}

const counter = (
	set: (update: (s: Counter) => Partial<Counter>) => void,
): Counter => ({
	count: 0,
	label: "a",
	increment: () => set((s) => ({ count: s.count + 1 })),
});

describe("createStore", () => {
	it("merges partial states and hands listeners old and new", () => {
		const store = createStore<Counter>(counter);
		const listener = vi.fn();
		const before = store.getState();
		store.subscribe(listener);
		store.getState().increment();
		expect(store.getState()).toMatchObject({ count: 1, label: "a" });
		expect(before.count).toBe(0);
		expect(listener).toHaveBeenCalledExactlyOnceWith(store.getState(), before);
	});

	it("stays silent when an updater returns the state itself", () => {
		const store = createStore<Counter>(counter);
		const listener = vi.fn();
		store.subscribe(listener);
		store.setState((s) => s);
		expect(listener).not.toHaveBeenCalled();
	});

	it("stops calling a listener once unsubscribed", () => {
		const store = createStore<Counter>(counter);
		const listener = vi.fn();
		store.subscribe(listener)();
		store.setState({ count: 5 });
		expect(listener).not.toHaveBeenCalled();
	});
});

describe("create", () => {
	it("re-renders only when the selected part changes", () => {
		const useCounter = create<Counter>(counter);
		const renders = vi.fn();
		function View() {
			const count = useCounter((s) => s.count);
			renders();
			return <p>{count}</p>;
		}
		render(<View />);
		act(() => useCounter.setState({ label: "b" }));
		expect(renders).toHaveBeenCalledTimes(1);
		act(() => useCounter.getState().increment());
		expect(screen.getByText("1")).toBeInstanceOf(HTMLElement);
		expect(renders).toHaveBeenCalledTimes(2);
	});
});

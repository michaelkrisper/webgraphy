// Keeping the page in step with the stores. The app is a single page that is
// never torn down, so views are plain module-level objects without lifecycle.

import { patch, settled } from "./dom.js";

/**
 * @template S
 * @typedef {{ getState: () => S, subscribe: (listener: (state: S) => void) => () => void }} Readable
 */

/** @type {Set<() => void>} */
const due = new Set();

/** @type {(error: unknown) => void} */
let failed = reportError;
/**
 * Decides what happens when a view cannot be updated.
 * @param {(error: unknown) => void} handler
 */
export function onViewFailure(handler) {
	failed = handler;
}

/** Brings every view up to date now instead of at the end of the task. */
export function flush() {
	// A set also visits what is added while it is walked.
	for (const job of due) {
		due.delete(job);
		try {
			job();
		} catch (error) {
			// One broken view must not keep the others from updating.
			failed(error);
		}
	}
}

/**
 * Runs the job once at the end of the current task, however often it is asked
 * for until then.
 * @param {() => void} job
 */
export function schedule(job) {
	if (due.size === 0) queueMicrotask(flush);
	due.add(job);
}

/**
 * A tree described by `render`, rendered again on `refresh()`. The root keeps
 * its tag.
 * @template {HTMLElement | SVGElement} E
 * @param {() => E} render
 */
export function view(render) {
	const node = settled(render());
	const job = () => patch(node, render());
	return { node, refresh: () => schedule(job) };
}

/**
 * Calls back whenever one of the selected values of a store changes. Returns
 * the function that stops it.
 * @template S
 * @param {Readable<S>} store
 * @param {(state: S) => readonly unknown[]} select
 * @param {() => void} onChange
 */
export function watch(store, select, onChange) {
	let current = select(store.getState());
	return store.subscribe((state) => {
		const next = select(state);
		if (next.every((value, i) => Object.is(value, current[i]))) return;
		current = next;
		onChange();
	});
}

/**
 * Remembers the last result for as long as the arguments stay the same.
 * @template {readonly unknown[]} A
 * @template R
 * @param {(...args: A) => R} compute
 * @returns {(...args: A) => R}
 */
export function memo(compute) {
	/** @type {{ args: A, result: R } | undefined} */
	let last;
	return (...args) => {
		if (!last || args.some((arg, i) => !Object.is(arg, last?.args[i])))
			last = { args, result: compute(...args) };
		return last.result;
	};
}

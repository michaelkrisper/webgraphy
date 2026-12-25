// A workspace without a browser: storage that only records what it is told,
// and a formula worker that computes on the spot.

import { mock } from "node:test";
import { setImmediate } from "node:timers/promises";
import { persistence } from "../../services/persistence.js";
import { evaluateFormulaSync } from "../../utils/formula.js";
import {
	flushPendingSaves,
	graphHistoryStore,
	graphStore,
} from "../graphStore.js";
import { notificationStore } from "../notificationStore.js";

export const store = () => graphStore.getState();
export const lastLabel = () => graphHistoryStore.getState().past.at(-1)?.label;
export const toasts = () =>
	notificationStore.getState().notifications.map((n) => n.message);

const initial = store();

/** Set `reply` to answer differently, `hold` to answer with `release()`. */
export const formulaWorker = {
	reply: evaluateFormulaSync,
	hold: false,
	held: [],
	release() {
		for (const answer of this.held.splice(0)) answer();
	},
	/** Requests are sent after a lazy import, so some turns later. */
	async waiting(count) {
		while (this.held.length < count) await setImmediate();
	},
};
globalThis.Worker = class {
	postMessage(request) {
		const answer = () => {
			let data;
			try {
				data = { ...formulaWorker.reply(request), id: request.id };
			} catch (error) {
				this.onerror(error);
				return;
			}
			this.onmessage({ data });
		};
		if (formulaWorker.hold) formulaWorker.held.push(answer);
		else queueMicrotask(answer);
	}
	terminate() {}
};

/** What the browser would still have from the last visit. */
export const saved = { appState: null, datasets: [], cleared: false };
globalThis.localStorage = {
	getItem: () => (saved.cleared ? "1" : null),
	removeItem: () => {
		saved.cleared = false;
	},
};

/** A loaded, empty workspace; every storage call counts from here. */
export function resetWorkspace() {
	Object.assign(saved, { appState: null, datasets: [], cleared: false });
	for (const name of Object.keys(persistence))
		if (typeof persistence[name] === "function")
			persistence[name] = mock.fn(async () => {});
	persistence.loadAppState = mock.fn(async () => saved.appState);
	persistence.getAllDatasets = mock.fn(async () => saved.datasets);
	Object.assign(formulaWorker, {
		reply: evaluateFormulaSync,
		hold: false,
		held: [],
	});
	graphStore.setState({ ...initial, isLoaded: true });
	void flushPendingSaves();
	for (const method of Object.values(persistence)) method.mock?.resetCalls();
	notificationStore.setState({ notifications: [] });
	graphHistoryStore.setState({ past: [], future: [] });
}

export const column = (values, extra) => {
	const finite = values.filter(Number.isFinite);
	return {
		isFloat64: false,
		refPoint: 0,
		bounds: { min: Math.min(...finite), max: Math.max(...finite) },
		data: new Float32Array(values),
		...extra,
	};
};

/** Columns "Time" (0, 10) and "Value" (1, 2) unless told otherwise. */
export const dataset = (id, extra) => ({
	id,
	name: id,
	columns: ["Time", "Value"],
	data: [column([0, 10]), column([1, 2])],
	rowCount: 2,
	xAxisColumn: "Time",
	...extra,
});

export const series = (id, extra) => ({
	id,
	sourceId: "ds-1",
	name: id,
	yColumn: "Value",
	yAxisId: "axis-1",
	pointStyle: "circle",
	pointColor: "#ff0000",
	lineStyle: "solid",
	lineColor: "#ff0000",
	hidden: false,
	...extra,
});

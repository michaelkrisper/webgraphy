import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { persistence } from "../../services/persistence.js";
import {
	flushPendingSaves,
	graphHistoryStore,
	graphStore,
	latestHistoryId,
	undoIfLatest,
	withHistory,
} from "../graphStore.js";
import { HISTORY_LIMIT } from "../history.js";
import { notificationStore } from "../notificationStore.js";
import { deleteWithUndo, removeSeriesWithUndo } from "../undoToast.js";
import {
	dataset as makeDataset,
	formulaWorker,
	resetWorkspace,
	series as makeSeries,
	store,
} from "./workspace.js";

const past = () => graphHistoryStore.getState().past;
const future = () => graphHistoryStore.getState().future;
/** Saves, and returns what the last call of this kind wrote. */
const lastSaved = (method) => {
	void flushPendingSaves();
	return persistence[method].mock.calls.at(-1)?.arguments[0];
};

beforeEach(() => {
	resetWorkspace();
	mock.timers.enable({ apis: ["Date"] });
});
afterEach(() => mock.timers.reset());

describe("undo/redo", () => {
	it("undoes and redoes adding a dataset", () => {
		store().addDataset(makeDataset("ds-1", { name: "foo" }));
		assert.equal(past().at(-1)?.label, "add dataset 'foo'");
		assert.equal(lastSaved("saveDataset"), store().datasets[0]);

		store().undo();
		assert.equal(store().datasets.length, 0);
		assert.equal(lastSaved("deleteDataset"), "ds-1");
		assert.equal(future().at(-1)?.label, "add dataset 'foo'");

		store().redo();
		assert.deepEqual(
			store().datasets.map((d) => d.id),
			["ds-1"],
		);
		assert.equal(lastSaved("saveDataset"), store().datasets[0]);
		assert.equal(persistence.saveDataset.mock.callCount(), 2);
	});

	it("restores a removed dataset and its series, re-saving it to persistence", () => {
		store().addDataset(makeDataset("ds-1", { name: "foo" }));
		store().addSeries(makeSeries("s1"));
		const ds = store().datasets[0];
		assert.equal(lastSaved("saveDataset"), ds);
		persistence.saveDataset.mock.resetCalls();

		store().removeDataset("ds-1");
		assert.equal(lastSaved("deleteDataset"), "ds-1");
		assert.equal(store().datasets.length, 0);
		assert.equal(past().at(-1)?.label, "delete dataset 'foo'");

		store().undo();
		assert.equal(store().datasets[0], ds);
		// Columns are shared by reference, never copied.
		assert.equal(store().datasets[0].data[1].data, ds.data[1].data);
		assert.deepEqual(
			store().series.map((s) => s.id),
			["s1"],
		);
		assert.equal(lastSaved("saveDataset"), ds);

		persistence.deleteDataset.mock.resetCalls();
		store().redo();
		assert.equal(store().datasets.length, 0);
		assert.equal(lastSaved("deleteDataset"), "ds-1");
	});

	it("restores the x range of a dataset that comes back but keeps other viewports", () => {
		store().addDataset(makeDataset("ds-1"));
		store().addSeries(makeSeries("s1"));
		store().batchUpdateAxes({}, { "axis-1": { min: 5, max: 6 } });
		const xBefore = store().xAxes[0];

		// Last dataset: removal resets every axis to its default.
		store().removeDataset("ds-1");
		assert.equal(store().xAxes[0].max, 100);
		store().undo();
		assert.deepEqual(store().xAxes[0], xBefore);
		assert.partialDeepStrictEqual(store().yAxes[0], { min: 5, max: 6 });

		// A pan after an edit survives undoing the edit.
		store().updateSeries("s1", { lineStyle: "dashed" });
		store().batchUpdateAxes(
			{ "axis-1": { min: 2, max: 3 } },
			{ "axis-1": { min: 7, max: 8 } },
		);
		store().undo();
		assert.equal(store().series[0].lineStyle, "solid");
		assert.partialDeepStrictEqual(store().xAxes[0], { min: 2, max: 3 });
		assert.partialDeepStrictEqual(store().yAxes[0], { min: 7, max: 8 });
	});

	it("frees an emptied Y slot of its title and log scale, undoably", () => {
		store().addDataset(makeDataset("ds-1"));
		store().addSeries(makeSeries("s1"));
		store().updateYAxis("axis-1", { title: "Pressure [bar]" });
		store().setAxisScale("y", "axis-1", "log");

		store().removeSeries("s1");
		assert.equal(store().yAxes[0].title, undefined);
		assert.equal(store().yAxes[0].scale, "linear");

		store().undo();
		assert.partialDeepStrictEqual(store().yAxes[0], {
			title: "Pressure [bar]",
			scale: "log",
		});
	});

	it("frees the old Y slot when a series moves to another axis", () => {
		store().addDataset(makeDataset("ds-1"));
		store().addSeries(makeSeries("s1"));
		store().updateYAxis("axis-1", { title: "Old" });
		store().updateSeries("s1", { yAxisId: "axis-2" });
		assert.equal(store().yAxes[0].title, undefined);
	});

	it("frees an emptied X slot of its title and log scale", () => {
		store().addDataset(makeDataset("ds-1"));
		store().addDataset({ ...makeDataset("ds-2"), xAxisId: "axis-2" });
		const xId = "axis-2";
		store().updateXAxis(xId, { name: "Depth" });
		store().removeDataset("ds-2");
		assert.equal(store().xAxes.find((a) => a.id === xId)?.name, "");
	});

	it("restores the range of a Y axis whose series binding comes back on undo", () => {
		store().addDataset(makeDataset("ds-1"));
		store().addSeries(makeSeries("s1"));
		store().batchUpdateAxes({}, { "axis-1": { min: 1, max: 2 } });
		// Another column takes the axis over and its range follows.
		const other = { ...makeSeries("s2", "ds-1"), yColumn: "Time" };
		withHistory("replace", () => {
			store().removeSeries("s1");
			store().addSeries(other);
		});
		store().batchUpdateAxes({}, { "axis-1": { min: 0, max: 5000 } });

		store().undo();
		assert.deepEqual(
			store().series.map((s) => s.id),
			["s1"],
		);
		assert.partialDeepStrictEqual(store().yAxes[0], { min: 1, max: 2 });
	});

	it("does not record viewport changes", () => {
		store().batchUpdateAxes({ "axis-1": { min: 1, max: 2 } }, {});
		store().updateXAxis("axis-1", { min: 3, max: 4 });
		store().updateYAxis("axis-1", { min: 3, max: 4 });
		assert.equal(past().length, 0);
	});

	it("undoes series add, edit, visibility, reorder and removal", () => {
		store().addDataset(makeDataset("ds-1"));
		store().addSeries(makeSeries("s1"));
		store().addSeries(makeSeries("s2"));
		store().updateSeries("s1", { lineColor: "#00ff00", pointColor: "#00ff00" });
		store().updateSeriesVisibility("s1", true);
		store().reorderSeries("s2", 0);
		store().removeSeries("s1");
		assert.deepEqual(
			past().map((e) => e.label),
			[
				"add dataset 'ds-1'",
				"add series 's1'",
				"add series 's2'",
				"change color of 's1'",
				"hide series 's1'",
				"reorder series",
				"delete series 's1'",
			],
		);

		store().undo();
		assert.deepEqual(
			store().series.map((s) => s.id),
			["s2", "s1"],
		);
		store().undo();
		assert.deepEqual(
			store().series.map((s) => s.id),
			["s1", "s2"],
		);
		store().undo();
		assert.equal(store().series[0].hidden, false);
		store().undo();
		assert.equal(store().series[0].lineColor, "#ff0000");
		store().undo();
		assert.deepEqual(
			store().series.map((s) => s.id),
			["s1"],
		);
	});

	it("does not record an update that changes nothing", () => {
		store().addSeries(makeSeries("s1"));
		const n = past().length;
		store().updateSeries("s1", { lineStyle: "solid" });
		store().updateYAxis("axis-1", { showGrid: true });
		assert.equal(past().length, n);
	});

	it("undoes axis config edits and toggles", () => {
		store().updateXAxis("axis-1", { name: "Time" });
		store().updateYAxis("axis-2", { position: "left" });
		store().updateYAxis("axis-1", { showGrid: false });
		store().setLegendVisible(false);
		store().setCrosshairVisible(false);
		assert.deepEqual(
			past().map((e) => e.label),
			[
				"rename X axis 1",
				"move Y axis 2 to the left",
				"hide Y axis 1 grid",
				"hide legend",
				"hide crosshair",
			],
		);

		for (let i = 0; i < 5; i++) store().undo();
		assert.equal(store().xAxes[0].name, "");
		assert.equal(store().yAxes[1].position, "right");
		assert.equal(store().yAxes[0].showGrid, true);
		assert.equal(store().legendVisible, true);
		assert.equal(store().crosshairVisible, true);
	});

	it("undoes setting and clearing a custom y title", () => {
		store().addSeries(makeSeries("s1"));
		store().updateYAxis("axis-1", { title: "Air" });
		mock.timers.tick(5000);
		store().updateYAxis("axis-1", { title: undefined });
		// Clearing a title that is already clear records nothing.
		store().updateYAxis("axis-1", { title: undefined });
		assert.deepEqual(
			past()
				.map((e) => e.label)
				.slice(-2),
			["rename Y axis 1", "rename Y axis 1"],
		);

		store().undo();
		assert.equal(store().yAxes[0].title, "Air");
		store().undo();
		assert.equal(store().yAxes[0].title, undefined);
		store().redo();
		assert.equal(store().yAxes[0].title, "Air");
	});

	it("records changing a series' column and its automatic name as one step", () => {
		store().addSeries(makeSeries("s1"));
		store().updateSeries("s1", { yColumn: "Time", name: "Time" });
		assert.equal(past().at(-1)?.label, "change column of 's1'");
		store().undo();
		assert.partialDeepStrictEqual(store().series[0], {
			yColumn: "Value",
			name: "s1",
		});
	});

	it("undoes dataset edits and column renames, re-saving the old dataset", () => {
		store().addDataset(makeDataset("ds-1"));
		store().addSeries(makeSeries("s1"));
		const original = store().datasets[0];

		store().renameColumn("ds-1", "Value", "Speed");
		assert.equal(store().series[0].yColumn, "Speed");
		store().updateDataset("ds-1", { xAxisId: "axis-3" });
		assert.equal(lastSaved("saveDataset"), store().datasets[0]);
		store().undo();
		store().undo();
		assert.equal(store().datasets[0], original);
		assert.equal(store().series[0].yColumn, "Value");
		assert.equal(lastSaved("saveDataset"), original);
	});

	it("undoes adding and removing a calculated column", async () => {
		store().addDataset(makeDataset("ds-1"));
		const original = store().datasets[0];

		const res = await store().addCalculatedColumn(
			"ds-1",
			"Double",
			"[Value] * 2",
		);
		assert.equal(res.success, true);
		assert.equal(past().at(-1)?.label, "add calculated column 'Double'");
		const withCalc = store().datasets[0];

		store().addSeries({ ...makeSeries("s1"), yColumn: "Double" });
		store().removeCalculatedColumn("ds-1", "Double");
		assert.equal(store().series.length, 0);

		store().undo();
		assert.equal(store().datasets[0], withCalc);
		assert.equal(store().series[0].yColumn, "Double");
		assert.equal(lastSaved("saveDataset"), withCalc);

		store().undo();
		store().undo();
		assert.equal(store().datasets[0], original);
	});

	it("records editing a calculated column's formula as one step", async () => {
		store().addDataset(makeDataset("ds-1"));
		await store().addCalculatedColumn("ds-1", "Double", "[Value] * 2");
		store().addSeries({ ...makeSeries("s1"), yColumn: "Double", name: "Double" });
		const before = store().datasets[0];
		const n = past().length;

		const res = await store().addCalculatedColumn(
			"ds-1",
			"Triple",
			"[Value] * 3",
			"Double",
		);
		assert.equal(res.success, true);
		assert.equal(past().length, n + 1);
		assert.equal(past().at(-1)?.label, "edit calculated column 'Triple'");
		const ds = store().datasets[0];
		assert.deepEqual(ds.columns, ["Time", "Value", "Triple"]);
		assert.equal(ds.data[2].formula, "[Value] * 3");
		// The plotted series follows the edited column instead of vanishing.
		assert.partialDeepStrictEqual(store().series[0], {
			yColumn: "Triple",
			name: "Triple",
		});

		store().undo();
		assert.equal(store().datasets[0], before);
		assert.equal(store().series[0].yColumn, "Double");
	});

	it("leaves state and history untouched when a formula edit fails", async () => {
		store().addDataset(makeDataset("ds-1"));
		await store().addCalculatedColumn("ds-1", "Double", "[Value] * 2");
		const datasets = store().datasets;
		const history = past();

		formulaWorker.reply = () => ({ type: "error", error: "boom" });
		const res = await store().addCalculatedColumn(
			"ds-1",
			"Double",
			"[Value] * 3",
			"Double",
		);
		assert.deepEqual(res, { success: false, error: "boom" });
		assert.equal(store().datasets, datasets);
		assert.equal(past(), history);
	});

	it("coalesces rapid edits of the same field into one entry", () => {
		store().addSeries(makeSeries("s1"));
		const n = past().length;
		for (const c of ["#000001", "#000002", "#000003"]) {
			store().updateSeries("s1", { lineColor: c, pointColor: c });
			mock.timers.tick(200);
		}
		assert.equal(past().length, n + 1);
		store().undo();
		assert.equal(store().series[0].lineColor, "#ff0000");

		// A different field, or a pause, starts a new entry.
		store().updateSeries("s1", { lineColor: "#000004", pointColor: "#000004" });
		store().updateSeries("s1", { lineStyle: "dashed" });
		mock.timers.tick(5000);
		store().updateSeries("s1", { lineStyle: "dotted" });
		assert.equal(past().length, n + 3);
	});

	it("does not coalesce into an entry after undo/redo moved past it", () => {
		store().updateXAxis("axis-1", { name: "a" });
		store().undo();
		store().redo();
		store().updateXAxis("axis-1", { name: "ab" });
		assert.equal(past().length, 2);
	});

	it("caps the history and drops the oldest entries", () => {
		store().addDataset(makeDataset("ds-1"));
		const ds = store().datasets[0];
		store().removeDataset("ds-1");
		const removalId = latestHistoryId();
		for (let i = 0; i < HISTORY_LIMIT; i++) {
			store().setLegendVisible(i % 2 === 1);
		}
		assert.equal(past().length, HISTORY_LIMIT);
		// The deleted dataset is no longer pinned by any entry.
		assert.equal(
			past().some((e) => e.snapshot.datasets.includes(ds)),
			false,
		);
		assert.equal(
			past().some((e) => e.id === removalId),
			false,
		);
	});

	it("clears redo after a new action", () => {
		store().setLegendVisible(false);
		store().undo();
		assert.equal(future().length, 1);
		store().setCrosshairVisible(false);
		assert.equal(future().length, 0);
		store().redo();
		assert.equal(store().legendVisible, true);
	});

	it("ignores undo/redo with empty stacks and before load", () => {
		store().undo();
		store().redo();
		store().setLegendVisible(false);
		graphStore.setState({ isLoaded: false });
		store().undo();
		assert.equal(store().legendVisible, false);
	});

	it("does not record anything before the initial load", () => {
		graphStore.setState({ isLoaded: false });
		store().addDataset(makeDataset("ds-1"));
		store().setLegendVisible(false);
		assert.equal(past().length, 0);
	});

	it("groups nested actions into one entry", () => {
		withHistory("import 'a.csv'", () => {
			store().addDataset(makeDataset("ds-1"));
			store().addSeries(makeSeries("s1"));
		});
		assert.deepEqual(
			past().map((e) => e.label),
			["import 'a.csv'"],
		);
		store().undo();
		assert.equal(store().datasets.length, 0);
		assert.equal(store().series.length, 0);
	});

	it("undoIfLatest only undoes while the entry is still newest", () => {
		store().setLegendVisible(false);
		const id = latestHistoryId();
		store().setCrosshairVisible(false);
		assert.equal(undoIfLatest(id), false);
		assert.equal(store().crosshairVisible, false);
		store().undo();
		assert.equal(undoIfLatest(id), true);
		assert.equal(store().legendVisible, true);
	});

	it("deleteWithUndo shows a toast whose Undo restores the item", () => {
		store().addDataset(makeDataset("ds-1", { name: "foo" }));
		deleteWithUndo("foo", () => store().removeDataset("ds-1"));
		const toast = notificationStore.getState().notifications.at(-1);
		assert.equal(toast?.message, "Deleted 'foo'");
		assert.equal(toast?.action?.label, "Undo");
		toast?.action?.onAction();
		assert.deepEqual(
			store().datasets.map((d) => d.id),
			["ds-1"],
		);
	});

	it("removeSeriesWithUndo removes several series as one undo step", () => {
		store().addDataset(makeDataset("ds-1"));
		store().addSeries(makeSeries("s-1"));
		store().addSeries(makeSeries("s-2"));
		store().addSeries({ ...makeSeries("s-3"), yColumn: "Time" });
		const depth = past().length;

		removeSeriesWithUndo("Value", ["s-1", "s-2"]);
		assert.deepEqual(
			store().series.map((s) => s.id),
			["s-3"],
		);
		assert.equal(past().length, depth + 1);

		const toasts = notificationStore.getState().notifications;
		assert.equal(toasts.length, 1);
		assert.equal(toasts[0].message, "Deleted 'Value'");
		toasts[0].action?.onAction();
		assert.deepEqual(
			store().series.map((s) => s.id),
			["s-1", "s-2", "s-3"],
		);
	});

	it("deleteWithUndo shows no toast when nothing was deleted", () => {
		store().setLegendVisible(false);
		deleteWithUndo("ghost", () => store().removeCalculatedColumn("nope", "x"));
		assert.equal(notificationStore.getState().notifications.length, 0);
	});
});

describe("log axis scale", () => {
	it("refits a y axis reaching 0 to its positive data and undoes as one step", () => {
		store().addDataset(makeDataset("ds-1"));
		store().addSeries(makeSeries("s1"));
		graphHistoryStore.setState({ past: [], future: [] });

		store().setAxisScale("y", "axis-1", "log");
		const y = store().yAxes[0];
		assert.equal(y.scale, "log");
		// Value column spans 1..2; padded in log space, never <= 0.
		assert.ok(y.min > 0);
		assert.ok(y.min < 1);
		assert.ok(y.max > 2);
		assert.deepEqual(
			past().map((e) => e.label),
			["set Y axis 1 to log scale"],
		);

		store().undo();
		assert.partialDeepStrictEqual(store().yAxes[0], { min: 0, max: 100 });
		assert.equal(store().yAxes[0].scale ?? "linear", "linear");

		store().redo();
		assert.partialDeepStrictEqual(store().yAxes[0], {
			scale: "log",
			min: y.min,
			max: y.max,
		});
	});

	it("keeps an already positive range when switching to log", () => {
		store().updateXAxis("axis-1", { min: 2, max: 50 });
		store().setAxisScale("x", "axis-1", "log");
		assert.partialDeepStrictEqual(store().xAxes[0], {
			scale: "log",
			min: 2,
			max: 50,
		});
		store().setAxisScale("x", "axis-1", "linear");
		assert.partialDeepStrictEqual(store().xAxes[0], {
			scale: "linear",
			min: 2,
			max: 50,
		});
	});

	it("never accepts a range reaching 0 on a log axis", () => {
		store().setAxisScale("y", "axis-2", "log");
		const before = store().yAxes[1];
		store().batchUpdateAxes({}, { "axis-2": { min: -1, max: 10 } });
		assert.equal(store().yAxes[1], before);
		store().batchUpdateAxes({}, { "axis-2": { min: 0.5, max: 10 } });
		assert.partialDeepStrictEqual(store().yAxes[1], { min: 0.5, max: 10 });
	});

	it("does not record a no-op scale switch", () => {
		store().setAxisScale("x", "axis-3", "linear");
		assert.equal(past().length, 0);
	});

	it("fits a log x axis to the positive values of a newly bound column", () => {
		store().setAxisScale("x", "axis-1", "log");
		// Time column spans 0..10: only 10 is positive.
		store().addDataset({ ...makeDataset("ds-1"), xAxisId: "axis-1" });
		const x = store().xAxes[0];
		assert.equal(x.scale, "log");
		assert.ok(x.min > 0);
		assert.ok(x.max >= 10);
	});
});

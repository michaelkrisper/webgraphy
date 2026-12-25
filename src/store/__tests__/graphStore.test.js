import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { persistence } from "../../services/persistence.js";
import { flushPendingSaves, graphStore } from "../graphStore.js";
import {
	column,
	dataset,
	formulaWorker,
	lastLabel,
	resetWorkspace,
	saved,
	series,
	store,
	toasts,
} from "./workspace.js";

const xAxis = (n) => store().xAxes[n - 1];
const yAxis = (n) => store().yAxes[n - 1];
const ids = (list) => list.map((item) => item.id);
const calls = (method) => persistence[method].mock.callCount();

beforeEach(resetWorkspace);
afterEach(() => mock.timers.reset());

describe("the x axis of a new dataset", () => {
	const at = (id, min, max, extra) =>
		dataset(id, {
			columns: ["Time"],
			data: [column([min, max], { isFloat64: true, ...extra })],
		});

	it("is an axis in use when its data is alike, else a free one", () => {
		store().addDataset(at("a", 0, 100));
		store().updateXAxis("axis-1", { min: -5, max: 105 });
		store().addDataset(at("b", 50, 150));
		store().addDataset(at("far away", 10_000, 10_100));
		store().addDataset(at("no dates", 0, 100, { isFloat64: false }));
		assert.deepEqual(
			store().datasets.map((d) => d.xAxisId),
			["axis-1", "axis-1", "axis-2", "axis-3"],
		);
		// The range the user set stays; a fresh axis is fitted.
		assert.partialDeepStrictEqual(xAxis(1), { min: -5, max: 105 });
		assert.partialDeepStrictEqual(xAxis(2), { min: 10_000, max: 10_100 });
	});

	it("is the first one once all nine are taken", () => {
		for (let i = 0; i < 10; i++)
			store().addDataset(at(`${i}`, i * 1e6, i * 1e6 + 1));
		assert.equal(store().datasets[8].xAxisId, "axis-9");
		assert.equal(store().datasets[9].xAxisId, "axis-1");
	});

	it("shows dates, categories or numbers after its column", () => {
		const labels = { categoryLabels: ["a", "b"] };
		store().addDataset(at("dates", 0, 1));
		store().addDataset(at("words", 0, 1, { isFloat64: false, ...labels }));
		store().addDataset(at("numbers", 0, 1, { isFloat64: false }));
		assert.deepEqual(
			store()
				.xAxes.slice(0, 3)
				.map((a) => a.xMode),
			["date", "categorical", "numeric"],
		);
	});

	it("plots over a time column if there is one, else over the first", () => {
		const three = [column([1]), column([2]), column([3])];
		const without = { data: three, xAxisColumn: undefined };
		store().addDataset(dataset("a", { ...without, columns: ["a", "Date", "b"] }));
		store().addDataset(dataset("b", { ...without, columns: ["a", "b", "c"] }));
		assert.deepEqual(
			store().datasets.map((d) => d.xAxisColumn),
			["Date", "a"],
		);
	});

	it("is fitted again when the dataset changes its axis or x column", () => {
		store().addDataset(at("a", 10, 20));
		store().addDataset(
			dataset("b", { data: [column([100, 200]), column([50, 60])] }),
		);
		store().updateDataset("b", { xAxisId: "axis-1" });
		assert.partialDeepStrictEqual(xAxis(1), {
			min: 100,
			max: 200,
			xMode: "numeric",
		});
		store().updateDataset("b", { xAxisColumn: "Value" });
		assert.partialDeepStrictEqual(xAxis(1), { min: 50, max: 60 });
	});
});

describe("axis ranges", () => {
	const nothing = column([Number.NaN, Number.NaN]);

	it("stay finite when the x column holds no number", () => {
		store().addDataset(dataset("ds-1", { data: [nothing, column([5, 7])] }));
		assert.partialDeepStrictEqual(xAxis(1), { min: 0, max: 100 });
		store().updateDataset("ds-1", { xAxisColumn: "Value" });
		store().updateDataset("ds-1", { xAxisColumn: "Time" });
		assert.partialDeepStrictEqual(xAxis(1), { min: 0, max: 100 });
	});

	it("ignore values that are no numbers", () => {
		const { min, max } = yAxis(1);
		store().batchUpdateAxes(
			{ "axis-1": { min: -Infinity, max: 3 }, "axis-2": { min: 1, max: 2 } },
			{ "axis-1": { min: Number.NaN, max: Number.NaN } },
		);
		assert.partialDeepStrictEqual(xAxis(1), { min: 0, max: 100 });
		assert.partialDeepStrictEqual(xAxis(2), { min: 1, max: 2 });
		assert.partialDeepStrictEqual(yAxis(1), { min, max });
	});

	it("leave the state alone when nothing changes", () => {
		const { xAxes } = store();
		store().batchUpdateAxes({ "axis-1": { min: 0, max: 100 } }, {});
		assert.equal(store().xAxes, xAxes);
	});
});

describe("a logarithmic axis", () => {
	it("is fitted to the positive values", () => {
		store().addDataset(
			dataset("ds-1", { data: [column([-3, 0, 2, 50]), column([1, 2, 3, 4])] }),
		);
		store().setAxisScale("x", "axis-1", "log");
		assert.equal(xAxis(1).scale, "log");
		assert.ok(xAxis(1).min > 0);
		assert.equal(lastLabel(), "set X axis 1 to log scale");
	});

	it("becomes linear again when it gets dates", () => {
		store().setAxisScale("x", "axis-1", "log");
		const dates = column([0, 1e12], { isFloat64: true });
		store().addDataset(dataset("ds-1", { data: [dates, column([1, 2])] }));
		assert.partialDeepStrictEqual(xAxis(1), { scale: "linear", xMode: "date" });
	});

	it("has a positive range even without positive data", () => {
		store().addDataset(
			dataset("ds-1", { data: [column([0, 1]), column([-2, -1])] }),
		);
		store().addSeries(series("s"));
		store().addSeries(series("orphan", { sourceId: "gone" }));
		store().setAxisScale("y", "axis-1", "log");
		assert.equal(yAxis(1).scale, "log");
		assert.ok(yAxis(1).min > 0);
	});
});

describe("removing", () => {
	it("a dataset takes its series along; the last one resets the axes", () => {
		store().addDataset(dataset("ds-1"));
		store().addDataset(dataset("ds-2"));
		store().addSeries(series("a"));
		store().addSeries(series("b", { sourceId: "ds-2" }));
		store().updateYAxis("axis-1", { showGrid: false });
		store().removeDataset("ds-1");
		assert.deepEqual(ids(store().series), ["b"]);
		assert.equal(yAxis(1).showGrid, false);
		store().removeDataset("ds-2");
		assert.deepEqual(store().datasets, []);
		assert.equal(yAxis(1).showGrid, true);
	});

	it("a column takes its series along and leaves the rest", () => {
		store().addDataset(dataset("ds-1"));
		store().addDataset(dataset("ds-2"));
		store().addSeries(series("a"));
		store().addSeries(series("b", { sourceId: "ds-2" }));
		const other = store().datasets[1];
		store().removeCalculatedColumn("ds-1", "Value");
		assert.deepEqual(store().datasets[0].columns, ["Time"]);
		assert.equal(store().datasets[1], other);
		assert.deepEqual(ids(store().series), ["b"]);
	});

	it("something unknown changes nothing", () => {
		store().addDataset(dataset("ds-1"));
		store().addSeries(series("a"));
		const before = [store().datasets, store().series];
		store().removeDataset("gone");
		store().removeSeries("gone");
		store().removeCalculatedColumn("gone", "Value");
		store().removeCalculatedColumn("ds-1", "gone");
		assert.deepEqual([store().datasets, store().series], before);
	});
});

describe("series", () => {
	beforeEach(() => {
		store().addDataset(dataset("ds-1"));
		for (const id of ["a", "b", "c"]) store().addSeries(series(id));
	});

	it("move to another place in the order", () => {
		store().reorderSeries("a", 2);
		assert.deepEqual(ids(store().series), ["b", "c", "a"]);
		store().reorderSeries("unknown", 0);
		assert.deepEqual(ids(store().series), ["b", "c", "a"]);
	});

	it("name their changes for the undo toast", () => {
		for (const [change, label] of [
			[{ pointStyle: "square" }, "change point style of 'a'"],
			[{ yAxisId: "axis-3" }, "move 'a' to Y axis 3"],
			[{ yColumn: "Time" }, "change column of 'a'"],
			[{ name: "" }, "rename series 'a'"],
		]) {
			store().updateSeries("a", change);
			assert.equal(lastLabel(), label);
		}
		// Without a name of its own it goes by its column.
		store().updateSeriesVisibility("a", true);
		assert.equal(lastLabel(), "hide series 'Time'");
	});

	it("show a preview without making it a change", () => {
		const label = lastLabel();
		store().setPreviewColor({ seriesId: "a", color: "#00ff00" });
		store().setPreviewStyle({ seriesId: "a", lineStyle: "dashed" });
		assert.equal(store().previewColor.color, "#00ff00");
		assert.equal(store().previewStyle.lineStyle, "dashed");
		assert.equal(lastLabel(), label);
	});
});

describe("renaming a column", () => {
	beforeEach(() => {
		store().addDataset(dataset("ds-1"));
		store().addDataset(dataset("ds-2"));
		store().addSeries(series("own name"));
		store().addSeries(series("Value"));
		store().addSeries(series("elsewhere", { sourceId: "ds-2" }));
	});

	it("carries the x column and the series with it", () => {
		store().renameColumn("ds-1", "Time", "Seconds");
		store().renameColumn("ds-1", "Value", " Temp ");
		assert.partialDeepStrictEqual(store().datasets[0], {
			columns: ["Seconds", "Temp"],
			xAxisColumn: "Seconds",
		});
		assert.deepEqual(
			store().series.map((s) => [s.name, s.yColumn]),
			[
				["own name", "Temp"],
				["Temp", "Temp"],
				["elsewhere", "Value"],
			],
		);
		assert.deepEqual(store().datasets[1].columns, ["Time", "Value"]);
	});

	it("refuses an empty or taken name", () => {
		const { datasets } = store();
		store().renameColumn("ds-1", "Value", "  ");
		assert.deepEqual(toasts(), []);
		store().renameColumn("ds-1", "Value", "Time");
		assert.match(toasts()[0], /a column named "Time" already exists/);
		assert.equal(store().datasets, datasets);
	});
});

describe("a calculated column", () => {
	const add = (name, formula, replaced) =>
		store().addCalculatedColumn("ds-1", name, formula, replaced);
	const valuesOf = (name) => {
		const { columns, data } = store().datasets[0];
		const { data: values, refPoint } = data[columns.indexOf(name)];
		return Array.from(values, (value) => value + refPoint);
	};

	beforeEach(() => store().addDataset(dataset("ds-1")));

	it("is computed and saved with its formula", async () => {
		assert.deepEqual(await add(" Twice ", "[Value] * 2"), { success: true });
		await flushPendingSaves();
		assert.deepEqual(valuesOf("Twice"), [2, 4]);
		assert.equal(store().datasets[0].data[2].formula, "[Value] * 2");
		assert.equal(
			persistence.saveDataset.mock.calls.at(-1).arguments[0],
			store().datasets[0],
		);
	});

	it("can be a regression over the x column", async () => {
		assert.deepEqual(await add("Fit", "linreg([Value])"), { success: true });
		assert.deepEqual(valuesOf("Fit"), [1, 2]);
	});

	it("becomes a dataset of its own when it has fewer rows", async () => {
		const day = 86_400;
		const time = column([0, 60, day, day + 60], { isFloat64: true });
		store().addDataset(
			dataset("days", {
				columns: ["Time", "Value", "Old"],
				data: [time, column([1, 3, 5, 9]), column([0, 0, 0, 0])],
				rowCount: 4,
			}),
		);
		const result = await store().addCalculatedColumn(
			"days",
			"Daily",
			"avgday([Value])",
			"Old",
		);
		assert.deepEqual(result, { success: true });
		const [, source, daily] = store().datasets;
		assert.deepEqual(source.columns, ["Time", "Value"]);
		assert.partialDeepStrictEqual(daily, {
			name: "Daily",
			columns: ["Time", "Daily"],
			xAxisId: source.xAxisId,
		});
		const { data, refPoint } = daily.data[1];
		assert.deepEqual(
			Array.from(data, (value) => value + refPoint),
			[2, 7],
		);
		assert.equal(lastLabel(), "edit calculated column 'Daily'");
	});

	it("replaces another one in place, its series following", async () => {
		store().addSeries(series("own name"));
		store().addSeries(series("Value"));
		await add("New", "[Time] + 1", "Value");
		assert.deepEqual(store().datasets[0].columns, ["Time", "New"]);
		assert.deepEqual(
			store().series.map((s) => [s.name, s.yColumn]),
			[
				["own name", "New"],
				["New", "New"],
			],
		);
		await add("Seconds", "[New] - 1", "Time");
		assert.equal(store().datasets[0].xAxisColumn, "Seconds");
	});

	it("says what is wrong with the request", async () => {
		for (const [name, formula, error] of [
			["", "[Value]", "Column name cannot be empty"],
			["Time", "[Value]", 'Column "Time" already exists'],
			["C", "linreg([gone])", "Column not found: gone"],
			["C", "[gone] + 1", /gone/],
			["C", "[Value] +", /./],
			["C", "linreg([Value]) + 1", /./],
			["C", "polyreg([Value], 2.5)", /./],
		]) {
			const result = await add(name, formula);
			assert.equal(result.success, false, formula);
			assert.match(result.error, new RegExp(error), formula);
		}
		const elsewhere = await store().addCalculatedColumn("gone", "C", "1");
		assert.equal(elsewhere.success, false);
		assert.deepEqual(store().datasets[0].columns, ["Time", "Value"]);
	});

	it("reports a calculation that fails or a worker that dies", async () => {
		formulaWorker.reply = () => ({ type: "error", error: "Too hard" });
		assert.equal((await add("C", "[Value]")).error, "Too hard");
		formulaWorker.reply = () => ({ type: "error" });
		assert.equal((await add("C", "[Value]")).error, "Calculation failed");
		formulaWorker.reply = () => {
			throw new Error("Out of memory");
		};
		assert.equal((await add("C", "[Value]")).error, "Out of memory");
	});

	describe("while it is being computed", () => {
		beforeEach(() => {
			formulaWorker.hold = true;
		});
		const release = async (count) => {
			await formulaWorker.waiting(count);
			formulaWorker.release();
		};

		it("does not bring back a dataset removed meanwhile", async () => {
			const adding = add("C", "[Value]");
			store().removeDataset("ds-1");
			await release(1);
			assert.equal((await adding).success, false);
			assert.deepEqual(store().datasets, []);
		});

		it("keeps other changes made meanwhile", async () => {
			const adding = [add("A", "[Value] * 2"), add("B", "[Value] * 3")];
			store().renameColumn("ds-1", "Value", "V");
			await release(2);
			await Promise.all(adding);
			assert.deepEqual(store().datasets[0].columns, ["Time", "V", "A", "B"]);
		});

		it("loses against one of the same name", async () => {
			const adding = [add("A", "[Value] * 2"), add("A", "[Value] * 3")];
			await release(2);
			assert.deepEqual(await Promise.all(adding), [
				{ success: true },
				{ success: false, error: 'Column "A" already exists' },
			]);
			assert.deepEqual(valuesOf("A"), [2, 4]);
		});
	});
});

describe("loading the workspace", () => {
	const load = async () => {
		graphStore.setState({ isLoaded: false });
		await store().loadPersistedState();
		assert.equal(store().isLoaded, true);
	};

	it("restores what was saved and fills up what is missing", async () => {
		const old = series("b");
		delete old.hidden;
		saved.datasets = [dataset("ds-1")];
		saved.appState = {
			series: [series("a", { hidden: true }), old],
			xAxes: [{ ...xAxis(2), name: "Kept", min: 1, max: 2 }],
			yAxes: [],
			legendVisible: true,
			crosshairVisible: false,
		};
		await load();
		assert.deepEqual(ids(store().datasets), ["ds-1"]);
		assert.deepEqual(
			store().series.map((s) => s.hidden),
			[true, false],
		);
		assert.equal(store().crosshairVisible, false);
		assert.equal(store().yAxes.length, 9);
		assert.deepEqual(
			ids(store().xAxes).sort(),
			Array.from({ length: 9 }, (_, i) => `axis-${i + 1}`),
		);
		assert.partialDeepStrictEqual(
			store().xAxes.find((a) => a.id === "axis-2"),
			{ name: "Kept", min: 1, max: 2 },
		);
	});

	it("keeps data that was saved without a view", async () => {
		saved.datasets = [dataset("ds-1")];
		await load();
		assert.deepEqual(ids(store().datasets), ["ds-1"]);
		// Half a view does not load, so all of it is saved.
		await flushPendingSaves();
		assert.equal(calls("saveDataset"), 0);
		assert.equal(calls("saveConfig"), 1);
		assert.equal(calls("saveViewport"), 1);
	});

	it("starts with demo data, which is saved but nothing to undo", async () => {
		await load();
		assert.equal(store().datasets.length, 1);
		assert.equal(store().datasets[0].demo, true);
		assert.ok(store().series.length > 0);
		assert.equal(lastLabel(), undefined);
		await flushPendingSaves();
		assert.equal(calls("saveDataset"), 1);
		assert.equal(calls("saveConfig"), 1);
		assert.equal(calls("saveViewport"), 1);
	});

	it("starts empty after the user has cleared everything", async () => {
		saved.cleared = true;
		await load();
		assert.deepEqual(store().datasets, []);
		assert.equal(saved.cleared, false);
	});

	it("shows demo data without saving when the storage is broken", async () => {
		persistence.loadAppState = mock.fn(async () => {
			throw new Error("no storage");
		});
		await load();
		assert.equal(store().datasets.length, 1);
		assert.equal(calls("disable"), 1);
		assert.match(toasts()[0], /Changes in this session won't be saved/);
	});

	it("adds demo data next to demo data", async () => {
		await store().loadDemoData();
		await store().loadDemoData();
		assert.equal(new Set(ids(store().datasets)).size, 2);
		assert.equal(lastLabel(), "load demo data");
	});

	it("can be replaced by a session", () => {
		const session = {
			datasets: [dataset("ds-1")],
			series: [series("a", { hidden: true }), series("b")],
			xAxes: [],
			yAxes: [],
			legendVisible: false,
			crosshairVisible: true,
		};
		store().replaceWorkspace(session, "open session");
		assert.deepEqual(ids(store().series), ["a", "b"]);
		assert.equal(store().series[0].hidden, true);
		assert.equal(store().xAxes.length, 9);
		assert.equal(store().legendVisible, false);
		assert.equal(lastLabel(), "open session");
	});
});

describe("saving", () => {
	const wait = () => {
		// The write itself waits for an idle moment after the pause.
		mock.timers.tick(250);
		mock.timers.tick(1);
	};
	const writes = () =>
		["saveDataset", "deleteDataset", "saveConfig", "saveViewport"].map(calls);

	beforeEach(() => {
		mock.timers.enable({ apis: ["setTimeout"] });
		// The timer of the test before is not one of these.
		void flushPendingSaves();
	});

	it("happens once after a run of changes", () => {
		store().setLegendVisible(false);
		for (let min = 1; min < 5; min++)
			store().updateXAxis("axis-1", { min, max: 9 });
		assert.deepEqual(writes(), [0, 0, 0, 0]);
		wait();
		assert.deepEqual(writes(), [0, 0, 1, 1]);
		assert.partialDeepStrictEqual(
			persistence.saveViewport.mock.calls[0].arguments[0].xAxes[0],
			{ min: 4, max: 9 },
		);
		assert.equal(
			persistence.saveConfig.mock.calls[0].arguments[0].legendVisible,
			false,
		);
	});

	it("writes only what has changed", () => {
		store().addDataset(dataset("ds-1"));
		store().addDataset(dataset("ds-2"));
		wait();
		assert.deepEqual(writes(), [2, 0, 0, 1]);
		store().renameColumn("ds-2", "Value", "V");
		wait();
		assert.deepEqual(writes(), [3, 0, 1, 1]);
		store().setHighlightedSeries("a");
		wait();
		assert.deepEqual(writes(), [3, 0, 1, 1]);
		store().addDataset(dataset("short-lived"));
		store().undo();
		wait();
		assert.equal(calls("saveDataset") + calls("deleteDataset"), 3);
	});

	it("can be brought forward and then happens no second time", async () => {
		store().setLegendVisible(false);
		await flushPendingSaves();
		wait();
		await flushPendingSaves();
		assert.deepEqual(writes(), [0, 0, 1, 0]);
	});

	it("tells when it is done, also with what was on its way", async () => {
		let written = false;
		persistence.saveConfig = async () => {
			await null;
			await null;
			written = true;
		};
		store().setLegendVisible(false);
		wait();
		assert.equal(written, false);
		await flushPendingSaves();
		assert.equal(written, true);
	});

	it("never happens before the saved state has been loaded", async () => {
		graphStore.setState({ isLoaded: false });
		store().setLegendVisible(false);
		wait();
		await flushPendingSaves();
		assert.deepEqual(writes(), [0, 0, 0, 0]);
	});

	it("does not write back what was just loaded", async () => {
		saved.datasets = [dataset("ds-1")];
		saved.appState = { ...store(), series: [series("a")] };
		graphStore.setState({ isLoaded: false });
		await store().loadPersistedState();
		await flushPendingSaves();
		assert.deepEqual(writes(), [0, 0, 0, 0]);
	});
});

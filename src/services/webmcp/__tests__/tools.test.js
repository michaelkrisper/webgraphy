import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { near } from "../../../__tests__/assertions.js";

import { graphHistoryStore, graphStore } from "../../../store/graphStore.js";
import { notificationStore } from "../../../store/notificationStore.js";
import { registerViewportCommands } from "../../../utils/viewportCommands.js";
import {
	formulaWorker,
	resetWorkspace,
} from "../../../store/__tests__/workspace.js";

import { createTools } from "../tools.js";

const T0 = 1_700_000_000;
// A value in the middle of a column: no read tool may ever return it.
const SENTINEL = 13.375;

const sensor = () => ({
	id: "ds-1",
	name: "Sensor",
	columns: ["Time", "Temp", "Flow", "Mode", "Empty"],
	data: [
		{
			isFloat64: true,
			refPoint: T0,
			bounds: { min: T0, max: T0 + 240 },
			data: new Float32Array([0, 60, 120, 180, 240]),
		},
		{
			isFloat64: false,
			refPoint: 0,
			bounds: { min: 10, max: 18 },
			data: new Float32Array([10, SENTINEL, Number.NaN, 16, 18]),
		},
		{
			isFloat64: false,
			refPoint: 1000,
			bounds: { min: 1001, max: 1005 },
			data: new Float32Array([1, 2, 3, 4, 5]),
			formula: "[Temp] + 1000",
		},
		{
			isFloat64: false,
			refPoint: 0,
			bounds: { min: 0, max: 1 },
			data: new Float32Array([0, 1, 0, 1, 0]),
			categoryLabels: ["on", "off"],
		},
		{
			isFloat64: false,
			refPoint: 0,
			bounds: { min: Infinity, max: -Infinity },
			data: new Float32Array(5).fill(Number.NaN),
		},
	],
	rowCount: 5,
	xAxisColumn: "Time",
	xAxisId: "axis-1",
});

const lab = (id = "ds-2", name = "Lab") => ({
	id,
	name,
	columns: ["x", "y"],
	data: [
		{
			isFloat64: false,
			refPoint: 0,
			bounds: { min: 0, max: 3 },
			data: new Float32Array([0, 1, 2, 3]),
		},
		{
			isFloat64: false,
			refPoint: 0,
			bounds: { min: 1, max: 8 },
			data: new Float32Array([1, 2, 4, 8]),
		},
	],
	rowCount: 4,
	xAxisColumn: "x",
	xAxisId: "axis-2",
});

const series = (id, yColumn, yAxisId = "axis-1", sourceId = "ds-1") => ({
	id,
	sourceId,
	name: yColumn,
	yColumn,
	yAxisId,
	pointStyle: "circle",
	pointColor: "#ff0000",
	lineStyle: "solid",
	lineColor: "#ff0000",
	hidden: false,
});

const axes = () => ({
	xAxes: Array.from({ length: 9 }, (_, i) => ({
		id: `axis-${i + 1}`,
		name: "",
		min: i === 0 ? T0 : 0,
		max: i === 0 ? T0 + 240 : 3,
		showGrid: i === 0,
		xMode: i === 0 ? "date" : "numeric",
		scale: "linear",
	})),
	yAxes: Array.from({ length: 9 }, (_, i) => ({
		id: `axis-${i + 1}`,
		name: `Axis ${i + 1}`,
		min: 0,
		max: 20,
		position: i % 2 === 0 ? "left" : "right",
		color: "#475569",
		showGrid: i === 0,
		scale: "linear",
	})),
});

const tools = createTools();
const actions = (({ undo, addCalculatedColumn }) => ({
	undo,
	addCalculatedColumn,
}))(graphStore.getState());
const call = (name, input) => {
	const tool = tools.find((t) => t.name === name);
	if (!tool) throw new Error(`no tool ${name}`);
	return tool.execute(input);
};
const textOf = async (name, input) => (await call(name, input)).content[0].text;
const jsonOf = async (name, input) => JSON.parse(await textOf(name, input));
const store = () => graphStore.getState();
const toasts = () => notificationStore.getState().notifications;

const expectError = async (name, input, match) => {
	const result = await call(name, input);
	assert.equal(result.isError, true);
	assert.match(result.content[0].text, /^Error: /);
	assert.match(result.content[0].text, match);
};

let unmountChart = null;
const mountChart = () => {
	const commands = { applyRange: mock.fn(), fitAll: mock.fn() };
	unmountChart = registerViewportCommands(commands);
	return commands;
};

beforeEach(() => {
	resetWorkspace();
	graphStore.setState({
		datasets: [sensor(), lab()],
		series: [series("s-temp", "Temp"), series("s-y", "y", "axis-2", "ds-2")],
		...axes(),
		legendVisible: true,
		crosshairVisible: true,
	});
});

afterEach(() => {
	graphStore.setState(actions);
	unmountChart?.();
	unmountChart = null;
	mock.restoreAll();
});

describe("tool definitions", () => {
	it("are snake_case with strict object schemas", () => {
		assert.deepEqual(
			tools.map((t) => t.name),
			[
				"get_workspace",
				"get_column_statistics",
				"list_formula_functions",
				"plot_column",
				"remove_series",
				"set_series_style",
				"set_axis",
				"fit_all",
				"add_calculated_column",
				"undo",
				"redo",
			],
		);
		for (const t of tools) {
			assert.match(t.name, /^[a-z]+(_[a-z]+)*$/);
			assert.ok(t.description.length > 40);
			assert.partialDeepStrictEqual(t.inputSchema, {
				type: "object",
				additionalProperties: false,
			});
		}
	});

	it("mark exactly the read-only tools and state the privacy rule", () => {
		const readOnly = tools
			.filter((t) => t.annotations?.readOnlyHint)
			.map((t) => t.name);
		assert.deepEqual(readOnly, [
			"get_workspace",
			"get_column_statistics",
			"list_formula_functions",
		]);
		for (const name of ["get_workspace", "get_column_statistics"]) {
			const t = tools.find((x) => x.name === name);
			assert.match(t?.description, /never individual row values/);
			assert.equal(t?.annotations?.untrustedContentHint, true);
		}
		assert.match(
			tools.find((x) => x.name === "get_column_statistics")?.description,
			/must hold at least 5 values/,
		);
	});
});

describe("input validation", () => {
	it("rejects unknown properties, missing and mistyped arguments", async () => {
		await expectError("get_workspace", { verbose: true }, /takes no input/);
		await expectError(
			"plot_column",
			{ dataset: "ds-1", column: "Temp", axis: 2 },
			/Unknown property "axis". Allowed: dataset, column, yAxis/,
		);
		await expectError(
			"plot_column",
			{ dataset: "ds-1" },
			/Missing required property "column"/,
		);
		await expectError(
			"plot_column",
			{ dataset: 7, column: "Temp" },
			/"dataset" must be a string/,
		);
		await expectError(
			"plot_column",
			{ dataset: "ds-1", column: "Flow", yAxis: 10 },
			/"yAxis" must be an integer from 1 to 9 or one of "new"/,
		);
		await expectError("plot_column", "Temp", /must be a JSON object/);
	});

	it("refuses to run before the workspace has loaded", async () => {
		graphStore.setState({ isLoaded: false });
		await expectError("get_workspace", {}, /still loading/);
	});

	it("turns unexpected exceptions into error text", async () => {
		await call("plot_column", { dataset: "ds-1", column: "Flow" });
		graphStore.setState({
			undo: () => {
				throw new Error("boom");
			},
		});
		await expectError("undo", {}, /boom/);
		graphStore.setState({
			undo: () => {
				throw "kaput";
			},
		});
		await expectError("undo", undefined, /kaput/);
	});
});

describe("get_workspace", () => {
	it("describes datasets, series and the axes in use", async () => {
		store().setLegendVisible(false);
		const ws = await jsonOf("get_workspace", {});
		assert.match(ws.summary, /2 dataset\(s\), 2 series\./);
		assert.equal(ws.datasets.length, 2);
		const [ds] = ws.datasets;
		assert.partialDeepStrictEqual(ds, {
			id: "ds-1",
			name: "Sensor",
			rows: 5,
			xColumn: "Time",
			xAxis: 1,
		});
		assert.deepEqual(ds.columns, [
			{
				name: "Time",
				kind: "date",
				min: T0,
				max: T0 + 240,
				minDate: new Date(T0 * 1000).toISOString(),
				maxDate: new Date((T0 + 240) * 1000).toISOString(),
			},
			{ name: "Temp", kind: "numeric", min: 10, max: 18 },
			{
				name: "Flow",
				kind: "numeric",
				min: 1001,
				max: 1005,
				formula: "[Temp] + 1000",
			},
			{ name: "Mode", kind: "categorical", categories: 2 },
			{ name: "Empty", kind: "numeric", min: null, max: null },
		]);
		assert.deepEqual(ws.series[0], {
			id: "s-temp",
			name: "Temp",
			dataset: "ds-1",
			column: "Temp",
			yAxis: 1,
			color: "#ff0000",
			lineStyle: "solid",
			lineWidth: 1,
			pointStyle: "circle",
			visible: true,
		});
		assert.deepEqual(
			ws.xAxes.map((a) => a.slot),
			[1, 2],
		);
		assert.partialDeepStrictEqual(ws.xAxes[0], {
			title: "Time",
			mode: "date",
			scale: "linear",
			datasets: ["ds-1"],
			minDate: new Date(T0 * 1000).toISOString(),
		});
		assert.deepEqual(ws.yAxes, [
			{
				slot: 1,
				title: "Temp",
				min: 0,
				max: 20,
				scale: "linear",
				side: "left",
				series: ["s-temp"],
			},
			{
				slot: 2,
				title: "y",
				min: 0,
				max: 20,
				scale: "linear",
				side: "right",
				series: ["s-y"],
			},
		]);
		assert.deepEqual(ws.freeYAxisSlots, [3, 4, 5, 6, 7, 8, 9]);
		assert.equal(ws.undo, "hide legend");
		assert.equal(ws.redo, null);
	});

	it("reports a differing point color and a hidden series", async () => {
		graphStore.setState({
			series: [{ ...series("s1", "Temp"), pointColor: "#00ff00", hidden: true }],
		});
		const ws = await jsonOf("get_workspace");
		assert.partialDeepStrictEqual(ws.series[0], {
			pointColor: "#00ff00",
			visible: false,
		});
	});

	it("never returns a row value", async () => {
		const outputs = await Promise.all([
			textOf("get_workspace", {}),
			textOf("get_column_statistics", { dataset: "ds-1", column: "Temp" }),
			textOf("get_column_statistics", { dataset: "ds-1", column: "Mode" }),
		]);
		for (const out of outputs) {
			assert.ok(!out.includes(String(SENTINEL)));
			assert.doesNotMatch(out, /"on"|"off"/);
		}
	});
});

describe("get_column_statistics", () => {
	it("computes n, missing, min, max, mean and sample std", async () => {
		const st = await jsonOf("get_column_statistics", {
			dataset: "Sensor",
			column: "Temp",
		});
		const values = [10, SENTINEL, 16, 18];
		const mean = values.reduce((a, b) => a + b) / 4;
		const std = Math.sqrt(values.reduce((a, v) => a + (v - mean) ** 2, 0) / 3);
		assert.partialDeepStrictEqual(st, {
			dataset: "Sensor",
			column: "Temp",
			kind: "numeric",
			xRange: "all rows",
			rows: 5,
			n: 4,
			missing: 1,
			min: 10,
			max: 18,
		});
		near(st.mean, mean, 9);
		near(st.std, std, 9);
	});

	it("adds the column's refPoint offset", async () => {
		const st = await jsonOf("get_column_statistics", {
			dataset: "ds-1",
			column: "Flow",
		});
		assert.partialDeepStrictEqual(st, { min: 1001, max: 1005, mean: 1003 });
		near(st.std, Math.sqrt(2.5), 9);
	});

	it("restricts to an X range given as dates or epoch seconds", async () => {
		const ramp = {
			id: "ds-3",
			name: "Ramp",
			columns: ["t", "v"],
			data: [
				{
					isFloat64: true,
					refPoint: T0,
					bounds: { min: T0, max: T0 + 540 },
					data: Float32Array.from({ length: 10 }, (_, i) => i * 60),
				},
				{
					isFloat64: false,
					refPoint: 0,
					bounds: { min: 0, max: 9 },
					data: Float32Array.from({ length: 10 }, (_, i) => i),
				},
			],
			rowCount: 10,
			xAxisColumn: "t",
			xAxisId: "axis-3",
		};
		graphStore.setState({ datasets: [sensor(), lab(), ramp] });
		const byDate = await jsonOf("get_column_statistics", {
			dataset: "ds-3",
			column: "v",
			xMin: new Date((T0 + 60) * 1000).toISOString(),
			xMax: T0 + 300,
		});
		assert.partialDeepStrictEqual(byDate, {
			rows: 5,
			n: 5,
			min: 1,
			max: 5,
			mean: 3,
		});
		assert.equal(byDate.xRange.minDate, new Date((T0 + 60) * 1000).toISOString());

		const open = await jsonOf("get_column_statistics", {
			dataset: "ds-3",
			column: "v",
			xMin: T0 + 240,
		});
		assert.partialDeepStrictEqual(open, { rows: 6, n: 6, min: 4, max: 9 });
		assert.partialDeepStrictEqual(open.xRange, { min: T0 + 240, max: null });
	});

	it("gives only counts over an X range of fewer than 5 values", async () => {
		// One row: min = max = mean would be that row's value.
		const one = await jsonOf("get_column_statistics", {
			dataset: "ds-1",
			column: "Temp",
			xMin: T0 + 60,
			xMax: T0 + 60,
		});
		assert.partialDeepStrictEqual(one, { rows: 1, n: 1, missing: 0 });
		assert.match(one.note, /Fewer than 5 values/);
		for (const key of ["min", "max", "mean", "std"]) {
			assert.ok(!(key in one));
		}
		assert.ok(!JSON.stringify(one).includes(String(SENTINEL)));

		// It counts values, not rows: five rows, but one of them is missing.
		const four = await jsonOf("get_column_statistics", {
			dataset: "ds-1",
			column: "Temp",
			xMin: T0,
		});
		assert.partialDeepStrictEqual(four, { rows: 5, n: 4, missing: 1 });
		assert.ok(!("mean" in four));
	});

	it("reports date statistics as dates too", async () => {
		const st = await jsonOf("get_column_statistics", {
			dataset: "ds-1",
			column: "Time",
		});
		assert.partialDeepStrictEqual(st, { kind: "date", mean: T0 + 120 });
		assert.equal(st.meanDate, new Date((T0 + 120) * 1000).toISOString());
	});

	it("gives counts only for categorical and empty columns", async () => {
		const cat = await jsonOf("get_column_statistics", {
			dataset: "ds-1",
			column: "Mode",
		});
		assert.partialDeepStrictEqual(cat, {
			kind: "categorical",
			categories: 2,
			n: 5,
		});
		assert.ok(!("mean" in cat));
		const empty = await jsonOf("get_column_statistics", {
			dataset: "ds-1",
			column: "Empty",
		});
		assert.partialDeepStrictEqual(empty, {
			n: 0,
			missing: 5,
			min: null,
			mean: null,
			std: null,
		});
	});

	it("explains bad references and bounds", async () => {
		await expectError(
			"get_column_statistics",
			{ dataset: "nope", column: "Temp" },
			/No dataset "nope". Datasets: "Sensor" \(id ds-1\), "Lab" \(id ds-2\)/,
		);
		await expectError(
			"get_column_statistics",
			{ dataset: "ds-1", column: "Pressure" },
			/no column "Pressure". Columns: Time, Temp, Flow, Mode, Empty/,
		);
		await expectError(
			"get_column_statistics",
			{ dataset: "ds-1", column: "Temp", xMin: "yesterday" },
			/epoch seconds or a date string; got "yesterday"/,
		);
		await expectError(
			"get_column_statistics",
			{ dataset: "ds-2", column: "y", xMax: "abc" },
			/must be numbers/,
		);
		await expectError(
			"get_column_statistics",
			{ dataset: "ds-2", column: "y", xMin: 3, xMax: 1 },
			/xMin must not be greater than xMax/,
		);
	});

	it("resolves unique dataset names and refuses ambiguous ones", async () => {
		graphStore.setState({ datasets: [lab("a"), lab("b")] });
		await expectError(
			"get_column_statistics",
			{ dataset: "Lab", column: "y" },
			/Several datasets are named "Lab"; pass the id instead: a, b/,
		);
		graphStore.setState({ datasets: [] });
		await expectError(
			"get_column_statistics",
			{ dataset: "Lab", column: "y" },
			/no datasets/,
		);
	});
});

describe("list_formula_functions", () => {
	it("lists syntax, functions and constants, optionally by category", async () => {
		const all = await jsonOf("list_formula_functions", {});
		assert.match(all.syntax.join(" "), /\[Temperature\]/);
		assert.ok(all.functions.length > 30);
		assert.deepEqual(all.functions[0], {
			signature: "sqrt(x)",
			description: "Square root",
			category: "math",
			example: "sqrt([dist]^2)",
		});
		assert.deepEqual(
			all.constants.map((c) => c.name),
			["pi", "e"],
		);

		const reg = await jsonOf("list_formula_functions", {
			category: "regression",
		});
		assert.equal(
			reg.functions.every((f) => f.category === "regression"),
			true,
		);
		assert.ok(reg.functions.length > 0);
		await expectError(
			"list_formula_functions",
			{ category: "magic" },
			/must be one of/,
		);
	});
});

describe("plot_column", () => {
	it("plots on the first free Y axis, undoably, with a toast", async () => {
		const out = await jsonOf("plot_column", { dataset: "ds-1", column: "Flow" });
		assert.equal(out.message, 'Plotted "Flow" from "Sensor" on Y axis 3.');
		const added = store().series.at(-1);
		assert.partialDeepStrictEqual(added, {
			sourceId: "ds-1",
			yColumn: "Flow",
			yAxisId: "axis-3",
		});
		assert.equal(out.series.id, added?.id);
		assert.equal(
			graphHistoryStore.getState().past.at(-1)?.label,
			"add series 'Flow'",
		);

		const toast = toasts()[0];
		assert.equal(toast.message, "AI agent: add series 'Flow'");
		toast.action?.onAction();
		assert.equal(store().series.length, 2);
	});

	it('honours an explicit slot and "new"', async () => {
		await call("plot_column", { dataset: "ds-1", column: "Flow", yAxis: 1 });
		assert.equal(store().series.at(-1)?.yAxisId, "axis-1");
		await call("plot_column", { dataset: "ds-1", column: "Flow", yAxis: "new" });
		assert.equal(store().series.at(-1)?.yAxisId, "axis-3");
	});

	it("draws categorical columns as points", async () => {
		await call("plot_column", { dataset: "ds-1", column: "Mode" });
		assert.partialDeepStrictEqual(store().series.at(-1), { lineStyle: "none" });
		assert.notEqual(store().series.at(-1)?.pointStyle, "none");
	});

	it("refuses the X column, duplicates and a full set of axes", async () => {
		await expectError(
			"plot_column",
			{ dataset: "ds-1", column: "Time" },
			/is the X column/,
		);
		await expectError(
			"plot_column",
			{ dataset: "ds-1", column: "Temp" },
			/already plotted on Y axis 1 as series s-temp/,
		);
		await expectError(
			"plot_column",
			{ dataset: "ds-1", column: "Temp", yAxis: 1 },
			/already plotted/,
		);
		graphStore.setState({
			series: Array.from({ length: 9 }, (_, i) =>
				series(`s${i}`, "Temp", `axis-${i + 1}`),
			),
		});
		await expectError(
			"plot_column",
			{ dataset: "ds-1", column: "Flow", yAxis: "new" },
			/All nine Y axes are in use/,
		);
		assert.equal(store().series.length, 9);
	});
});

describe("remove_series", () => {
	it("removes by id or unique name", async () => {
		assert.equal(
			await textOf("remove_series", { series: "s-temp" }),
			'Removed series "Temp".',
		);
		await call("remove_series", { series: "y" });
		assert.equal(store().series.length, 0);
		assert.match(toasts().at(-1)?.message, /^AI agent: delete series/);
		await expectError("remove_series", { series: "y" }, /Nothing is plotted/);
	});

	it("explains unknown and ambiguous series", async () => {
		await expectError(
			"remove_series",
			{ series: "nope" },
			/No series "nope". Series: "Temp" \(id s-temp\), "y" \(id s-y\)/,
		);
		graphStore.setState({
			series: [series("a", "Temp"), series("b", "Temp", "axis-2")],
		});
		await expectError(
			"remove_series",
			{ series: "Temp" },
			/pass the id instead: a, b/,
		);
	});
});

describe("set_series_style", () => {
	it("sets color, line and point style as one step", async () => {
		const out = await jsonOf("set_series_style", {
			series: "s-temp",
			color: "#AbC",
			lineStyle: "dashed",
			pointStyle: "none",
		});
		assert.partialDeepStrictEqual(out.series, {
			color: "#aabbcc",
			lineStyle: "dashed",
			pointStyle: "none",
		});
		assert.partialDeepStrictEqual(store().series[0], {
			lineColor: "#aabbcc",
			pointColor: "#aabbcc",
		});
		assert.equal(graphHistoryStore.getState().past.length, 1);
	});

	it("hides and shows, folding a restyle into the same step", async () => {
		await call("set_series_style", { series: "s-temp", visible: false });
		assert.equal(store().series[0].hidden, true);
		assert.equal(
			graphHistoryStore.getState().past.at(-1)?.label,
			"hide series 'Temp'",
		);

		await call("set_series_style", {
			series: "s-temp",
			visible: true,
			color: "#123456",
		});
		assert.partialDeepStrictEqual(store().series[0], {
			hidden: false,
			lineColor: "#123456",
		});
		assert.equal(
			graphHistoryStore.getState().past.at(-1)?.label,
			"restyle series 'Temp'",
		);

		// Already visible: no visibility step is recorded.
		const n = graphHistoryStore.getState().past.length;
		await call("set_series_style", { series: "s-temp", visible: true });
		assert.equal(graphHistoryStore.getState().past.length, n);
	});

	it("refuses an empty change, an invisible style and bad colors", async () => {
		await expectError(
			"set_series_style",
			{ series: "s-temp" },
			/at least one of/,
		);
		await expectError(
			"set_series_style",
			{ series: "s-temp", lineStyle: "none", pointStyle: "none" },
			/cannot both be "none"/,
		);
		await expectError(
			"set_series_style",
			{ series: "s-temp", color: "red" },
			/"color" has an invalid format: Hex color/,
		);
		await expectError(
			"set_series_style",
			{ series: "s-temp", lineWidth: 12 },
			/"lineWidth" must be a number from 0.5 to 10/,
		);
	});

	it("sets the line width, storing the default as absent", async () => {
		const out = await jsonOf("set_series_style", {
			series: "s-temp",
			lineWidth: 2.5,
		});
		assert.partialDeepStrictEqual(out.series, { lineWidth: 2.5 });
		assert.equal(store().series[0].lineWidth, 2.5);
		assert.equal(
			graphHistoryStore.getState().past.at(-1)?.label,
			"change line width of 'Temp'",
		);

		const back = await jsonOf("set_series_style", {
			series: "s-temp",
			lineWidth: 1,
		});
		assert.partialDeepStrictEqual(back.series, { lineWidth: 1 });
		assert.equal(store().series[0].lineWidth, undefined);
	});
});

describe("set_axis", () => {
	it("sets a range through the mounted chart", async () => {
		const chart = mountChart();
		await call("set_axis", { axis: "y", slot: 1, min: -5, max: "25" });
		assert.deepEqual(chart.applyRange.mock.calls.at(-1).arguments, [
			"y",
			"axis-1",
			{
				min: -5,
				max: 25,
			},
		]);

		await call("set_axis", {
			axis: "x",
			slot: 1,
			min: new Date((T0 + 20) * 1000).toISOString(),
			max: T0 + 100,
		});
		assert.deepEqual(chart.applyRange.mock.calls.at(-1).arguments, [
			"x",
			"axis-1",
			{
				min: T0 + 20,
				max: T0 + 100,
			},
		]);
		// A view change, not an undo step.
		assert.equal(graphHistoryStore.getState().past.length, 0);
	});

	it("changes nothing when the chart is not mounted", async () => {
		await expectError(
			"set_axis",
			{ axis: "y", slot: 1, scale: "log", min: 1, max: 10 },
			/chart is not on screen/,
		);
		assert.equal(store().yAxes[0].scale, "linear");
	});

	it("switches the scale and sets an X title, undoably", async () => {
		const out = await jsonOf("set_axis", { axis: "y", slot: 2, scale: "log" });
		assert.partialDeepStrictEqual(out.axis, { slot: 2, scale: "log" });
		assert.equal(
			graphHistoryStore.getState().past.at(-1)?.label,
			"set Y axis 2 to log scale",
		);
		assert.equal(toasts().at(-1)?.message, "AI agent: set Y axis 2 to log scale");

		await call("set_axis", {
			axis: "x",
			slot: 2,
			scale: "log",
			title: " Depth ",
		});
		assert.partialDeepStrictEqual(store().xAxes[1], {
			scale: "log",
			name: "Depth",
		});
		assert.equal(
			graphHistoryStore.getState().past.at(-1)?.label,
			"edit X axis 2",
		);

		const reset = await jsonOf("set_axis", { axis: "x", slot: 2, title: "" });
		assert.equal(reset.axis.title, "x");
	});

	it("sets and resets a custom Y title", async () => {
		const before = await jsonOf("set_axis", {
			axis: "y",
			slot: 1,
			title: " Level (m) ",
		});
		assert.equal(before.axis.title, "Level (m)");
		assert.equal(store().yAxes[0].title, "Level (m)");

		const reset = await jsonOf("set_axis", { axis: "y", slot: 1, title: "" });
		assert.equal(store().yAxes[0].title, undefined);
		assert.notEqual(reset.axis.title, "Level (m)");
	});

	it("checks the log range against the scale being set", async () => {
		mountChart();
		await expectError(
			"set_axis",
			{ axis: "y", slot: 1, scale: "log", min: 0, max: 10 },
			/greater than 0 on a log axis/,
		);
		await expectError(
			"set_axis",
			{ axis: "y", slot: 1, min: 5, max: 5 },
			/Max must be greater than Min/,
		);
		await expectError(
			"set_axis",
			{ axis: "y", slot: 1, min: "low", max: 5 },
			/Min must be a number/,
		);
	});

	it("explains what cannot be set", async () => {
		await expectError(
			"set_axis",
			{ axis: "y", slot: 5, scale: "log" },
			/Y axis 5 shows no data/,
		);
		await expectError(
			"set_axis",
			{ axis: "x", slot: 3, title: "t" },
			/X axis 3 shows no data/,
		);
		await expectError("set_axis", { axis: "y", slot: 1 }, /at least one of/);
		await expectError(
			"set_axis",
			{ axis: "x", slot: 1, scale: "log" },
			/shows date values/,
		);
		await expectError(
			"set_axis",
			{ axis: "y", slot: 1, min: 1 },
			/min and max together/,
		);
		await expectError(
			"set_axis",
			{ axis: "z", slot: 1, min: 1 },
			/"axis" must be one of "x", "y"/,
		);
		await expectError(
			"set_axis",
			{ axis: "y", slot: 1.5 },
			/"slot" must be an integer/,
		);
	});
});

describe("fit_all", () => {
	it("fits through the mounted chart", async () => {
		await expectError("fit_all", {}, /chart is not on screen/);
		const chart = mountChart();
		assert.match(await textOf("fit_all", {}), /Fitting all axes/);
		assert.equal(chart.fitAll.mock.callCount(), 1);
	});

	it("needs something plotted", async () => {
		mountChart();
		graphStore.setState({ series: [] });
		await expectError("fit_all", {}, /Nothing is plotted/);
	});

	it("stops calling an unmounted chart", async () => {
		const chart = mountChart();
		unmountChart?.();
		await expectError("fit_all", {}, /chart is not on screen/);
		assert.equal(chart.fitAll.mock.callCount(), 0);
	});
});

describe("add_calculated_column", () => {
	it("returns parse errors verbatim with their position", async () => {
		formulaWorker.reply = () => assert.fail("the worker was asked");
		await expectError(
			"add_calculated_column",
			{ dataset: "ds-1", name: "Bad", formula: "[Temp] * [Nope]" },
			/^Error: Formula error: .*Nope.*\(at character \d+\)$/,
		);
		await expectError(
			"add_calculated_column",
			{ dataset: "ds-1", name: "Fit", formula: "linreg([Temp]) + 1" },
			/Formula error: linreg\(\[col\]\): must be the entire formula/,
		);
		await expectError(
			"add_calculated_column",
			{ dataset: "ds-1", name: "Fit", formula: "linreg([Nope])" },
			/no column "Nope"/,
		);
		await expectError(
			"add_calculated_column",
			{ dataset: "ds-1", name: " Temp ", formula: "[Flow]" },
			/already has a column "Temp"/,
		);
		await expectError(
			"add_calculated_column",
			{ dataset: "ds-1", name: "  ", formula: "[Flow]" },
			/"name" must not be empty/,
		);
	});

	it("computes the column through the store, undoably", async () => {
		const out = await jsonOf("add_calculated_column", {
			dataset: "Sensor",
			name: "Double",
			formula: "[Temp] * 2",
		});
		assert.deepEqual(out.column, {
			name: "Double",
			kind: "numeric",
			min: 20,
			max: 36,
			formula: "[Temp] * 2",
		});
		assert.ok(store().datasets[0].columns.includes("Double"));
		assert.equal(
			toasts().at(-1)?.message,
			"AI agent: add calculated column 'Double'",
		);
	});

	it("accepts a regression formula", async () => {
		const out = await jsonOf("add_calculated_column", {
			dataset: "ds-2",
			name: "Trend",
			formula: "linreg([y])",
		});
		assert.equal(out.column.name, "Trend");
	});

	it("reports a time-bucket result as a new dataset", async () => {
		const out = await jsonOf("add_calculated_column", {
			dataset: "ds-1",
			name: "Daily",
			formula: "avgDay([Temp])",
		});
		assert.match(out.message, /became a new dataset/);
		assert.partialDeepStrictEqual(out.dataset, { name: "Daily", rows: 1 });
	});

	it("relays a failed calculation", async () => {
		formulaWorker.reply = () => ({
			type: "error",
			error: "Division by zero everywhere",
		});
		await expectError(
			"add_calculated_column",
			{ dataset: "ds-1", name: "Ratio", formula: "[Temp] / 0" },
			/Division by zero everywhere/,
		);
		graphStore.setState({
			addCalculatedColumn: mock.fn(async () => ({ success: false })),
		});
		await expectError(
			"add_calculated_column",
			{ dataset: "ds-1", name: "Ratio", formula: "[Temp] / 2" },
			/Calculation failed/,
		);
	});
});

describe("undo and redo", () => {
	it("undo and redo the latest change and say which", async () => {
		assert.equal(await textOf("undo", {}), "Nothing to undo.");
		assert.equal(await textOf("redo", {}), "Nothing to redo.");
		await call("plot_column", { dataset: "ds-1", column: "Flow" });
		assert.equal(await textOf("undo", {}), "Undid \"add series 'Flow'\".");
		assert.equal(store().series.length, 2);
		assert.equal(toasts().at(-1)?.message, "AI agent undid: add series 'Flow'");
		assert.equal(await textOf("redo", {}), "Redid \"add series 'Flow'\".");
		assert.equal(store().series.length, 3);
	});
});

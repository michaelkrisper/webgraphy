import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { THEMES } from "../../themes.js";
import { axisTitle, chartLayout, sceneContext } from "../chartLayout.js";

const column = (values, more) => ({
	data: new Float32Array(values),
	refPoint: 0,
	...more,
});
const dataset = (id, xAxisId, columns = ["t", "v"], more) => ({
	id,
	name: id,
	columns,
	xAxisColumn: columns[0],
	xAxisId,
	rowCount: 2,
	data: [column([0, 1]), column([0, 1], more)],
});
const xAxis = (id, more) => ({
	id,
	name: "",
	min: 0,
	max: 1,
	xMode: "numeric",
	showGrid: true,
	...more,
});
const yAxis = (id, position, more) => ({
	id,
	name: id,
	min: 0,
	max: 100,
	position,
	color: "#123456",
	showGrid: true,
	...more,
});
const series = (id, sourceId, yAxisId, more) => ({
	id,
	sourceId,
	name: id,
	yColumn: "v",
	yAxisId,
	lineColor: "#ff0000",
	...more,
});

const layout = (list, datasets, xAxes, yAxes) =>
	chartLayout(list, datasets, xAxes, yAxes, 1000, 600);

describe("chartLayout", () => {
	it("puts y axes side by side, outwards from the plot", () => {
		const { padding, yStrips, chartWidth } = layout(
			["a", "b", "c", "d"].map((id) => series(id, "ds", id)),
			[dataset("ds", "x")],
			[xAxis("x")],
			[
				yAxis("a", "left"),
				yAxis("b", "right", { max: 10_000 }),
				yAxis("c", "left", { max: 1_000_000 }),
				yAxis("d", "right"),
				yAxis("unused", "left"),
			],
		);
		assert.deepEqual(Object.keys(yStrips).sort(), ["a", "b", "c", "d"]);
		assert.equal(yStrips.c.left, 20);
		assert.equal(yStrips.a.left, 20 + yStrips.c.width);
		assert.equal(padding.left, yStrips.a.left + yStrips.a.width);
		assert.equal(yStrips.b.left, 1000 - padding.right);
		assert.equal(yStrips.d.left, yStrips.b.left + yStrips.b.width);
		assert.equal(yStrips.d.left + yStrips.d.width, 980);
		assert.equal(chartWidth, 1000 - padding.left - padding.right);
	});

	it("makes a y axis as wide as its labels", () => {
		const width = (axis, more) =>
			layout(
				[series("s", "ds", "y")],
				[dataset("ds", "x", undefined, more)],
				[xAxis("x")],
				[yAxis("y", "left", axis)],
			).yStrips.y.width;
		assert.equal(width({ max: 100 }), 24 + 3 * 6);
		assert.equal(width({ max: 0.01 }), 24 + 6 * 6);
		assert.equal(width({ min: 0.1, max: 1000, scale: "log" }), 24 + 4 * 6);
		assert.equal(width({}, { categoryLabels: ["no", "maybe"] }), 24 + 5 * 6);
		// Up to a point.
		assert.equal(width({}, { categoryLabels: ["x".repeat(99)] }), 124);
	});

	it("puts x axes one below the other, by their first dataset", () => {
		const { xAxes, xRows, padding } = layout(
			["a", "b", "c"].map((id) => series(id, id, "y")),
			[dataset("a", "two"), dataset("b", "one"), dataset("c", "two")],
			[xAxis("one"), xAxis("two", { xMode: "date" }), xAxis("three")],
			[yAxis("y", "left")],
		);
		assert.deepEqual(
			xAxes.map((axis) => axis.id),
			["two", "one"],
		);
		assert.equal(xRows.two.top, 0);
		assert.equal(xRows.one.top, xRows.two.height);
		assert.equal(padding.bottom, xRows.two.height + xRows.one.height);
	});

	it("leaves a margin without any axes", () => {
		const { padding } = layout([], [dataset("a", "x")], [xAxis("x")], []);
		assert.deepEqual(padding, { top: 20, right: 20, bottom: 60, left: 20 });
	});
});

describe("axisTitle", () => {
	const list = [series("s", "a", "y"), series("t", "b", "y")];
	const datasets = [
		dataset("a", "x", ["time", "v"]),
		dataset("b", "x", ["date", "v"]),
		dataset("c", "x", ["not plotted", "v"]),
	];
	const title = (axis) =>
		axisTitle(axis, layout(list, datasets, [xAxis("x")], []), list);

	it("is the given one, else that of the columns or series", () => {
		assert.equal(title(xAxis("x")), "time / date");
		assert.equal(title(xAxis("x", { name: "When" })), "When");
		assert.equal(title(yAxis("y", "left")), "s / t");
		assert.equal(title(yAxis("y", "left", { title: "Flow" })), "Flow");
	});
});

describe("sceneContext", () => {
	const theme = THEMES.light;
	const context = (list, datasets = [dataset("ds", "x")]) =>
		sceneContext(
			layout(list, datasets, [xAxis("x")], [yAxis("y", "right")]),
			list,
			theme,
			{ dpr: 2, pixelWidth: 2000, pixelHeight: 1200 },
		);

	it("colours an x title like its series if they share a colour", () => {
		const a = series("a", "ds", "y");
		const b = series("b", "ds", "y", { lineColor: "#00ff00" });
		assert.deepEqual(context([a]).xAxes[0].title, {
			text: "t",
			color: "#ff0000",
		});
		assert.equal(context([a, b]).xAxes[0].title.color, theme.labelColor);
	});

	it("writes a y title series by series", () => {
		const [axis] = context([
			series("a", "ds", "y"),
			series("b", "ds", "y", { lineColor: "#00ff00" }),
		]).yAxes;
		assert.equal(axis.isLeft, false);
		assert.deepEqual(axis.title, [
			{ text: "a", color: "#ff0000" },
			{ text: " / ", color: theme.labelColor },
			{ text: "b", color: "#00ff00" },
		]);
	});
});

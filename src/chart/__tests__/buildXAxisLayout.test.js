import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildXAxisLayout } from "../buildXAxisLayout.js";

const layout = (axis, { width = 500, labels, ticks, columns = ["t"] } = {}) =>
	buildXAxisLayout(
		{
			id: "axis-1",
			min: 0,
			max: 100,
			xMode: "numeric",
			showGrid: true,
			name: "",
			...axis,
		},
		width,
		"red",
		labels,
		ticks,
		columns.map((xAxisColumn) => ({ xAxisColumn })),
	);

describe("the ticks of an x axis", () => {
	it("are round numbers up to and just past the ends", () => {
		const { result, step, precision } = layout({}).ticks;
		assert.deepEqual([step, precision], [10, 0]);
		assert.deepEqual(result.slice(0, 3), [-10, 0, 10]);
		assert.equal(result.at(-1), 110);
	});

	it("get fewer on a narrow chart", () => {
		assert.equal(layout({}, { width: 120 }).ticks.step, 50);
	});

	it("are powers of ten on a log axis", () => {
		const { scale, ticks } = layout({ min: 1, max: 1000, scale: "log" });
		assert.equal(scale, "log");
		assert.deepEqual(ticks.result, [1, 10, 100, 1000]);
		assert.ok(ticks.minorTicks.includes(20));
	});

	it("are times with a label for the day on a date axis", () => {
		const min = new Date(2026, 0, 1).getTime() / 1000;
		const day = { min, max: min + 86_400, xMode: "date" };
		const { result, isXDate, secondaryLabels } = layout(day).ticks;
		assert.equal(isXDate, true);
		assert.ok(result.some((tick) => tick.timestamp === min + 12 * 3600));
		assert.ok(secondaryLabels.some((day) => day.timestamp === min));
	});

	it("are the categories, or the ones given that are in sight", () => {
		const labels = ["a", "b", "c"];
		const axis = { min: 0, max: 2, xMode: "categorical" };
		assert.deepEqual(layout(axis, { labels }).ticks.result, [0, 1, 2]);
		const ticks = [0, 1, 5];
		assert.deepEqual(layout(axis, { labels, ticks }).ticks.result, [0, 1]);
	});

	it("are none without a range or without room", () => {
		assert.deepEqual(layout({ min: 1, max: 1 }).ticks.result, []);
		assert.deepEqual(layout({}, { width: 0 }).ticks.result, []);
	});
});

describe("the title of an x axis", () => {
	it("is its name, else the columns on it", () => {
		assert.equal(layout({ name: "Mine" }).title, "Mine");
		assert.equal(layout({}, { columns: ["a", "b", "a"] }).title, "a / b");
		assert.equal(layout({}, { columns: [] }).title, "");
	});
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { describeChart } from "../chartDescription.js";

/**
 * This string is the only thing a screen reader gets from the plot, so it is
 * asserted on content rather than on shape.
 */

const series = (over = {}) => ({
	id: "s1",
	name: "Temperature",
	yColumn: "temp",
	sourceId: "ds-1",
	yAxisId: "axis-1",
	lineColor: "#f00",
	hidden: false,
	...over,
});

const dataset = (over = {}) => ({ id: "ds-1", xAxisId: "axis-1", ...over });

const xAxis = (over = {}) => ({
	id: "axis-1",
	name: "Time",
	min: 0,
	max: 100,
	xMode: "numeric",
	...over,
});

const yAxis = (over = {}) => ({
	id: "axis-1",
	name: "Celsius",
	min: -5,
	max: 40,
	...over,
});

const base = {
	series: [series()],
	datasets: [dataset()],
	xAxes: [xAxis()],
	yAxes: [yAxis()],
};

describe("describeChart", () => {
	it("says the chart is empty when nothing is plotted", () => {
		assert.equal(
			describeChart({ ...base, series: [] }),
			"Empty chart. No data series are displayed.",
		);
	});

	it("treats a chart of only hidden series as empty", () => {
		assert.ok(
			describeChart({ ...base, series: [series({ hidden: true })] }).includes(
				"Empty chart",
			),
		);
	});

	it("names the series and both axis ranges", () => {
		const label = describeChart(base);

		assert.ok(label.includes("1 data series: Temperature."));
		assert.ok(label.includes("Time from 0 to 100."));
		assert.ok(label.includes("Celsius from -5 to 40."));
	});

	it("excludes hidden series from the list", () => {
		const label = describeChart({
			...base,
			series: [series(), series({ id: "s2", name: "Humidity", hidden: true })],
		});

		assert.ok(label.includes("Temperature"));
		assert.ok(!label.includes("Humidity"));
	});

	it("falls back to the column name for an unnamed series", () => {
		const label = describeChart({
			...base,
			series: [series({ name: "", yColumn: "raw_value" })],
		});
		assert.ok(label.includes("raw_value"));
	});

	it("switches to a count once there are many series", () => {
		const many = Array.from({ length: 9 }, (_, i) =>
			series({ id: `s${i}`, name: `Series ${i}` }),
		);
		const label = describeChart({ ...base, series: many });

		assert.ok(label.includes("9 data series, including"));
		assert.ok(label.includes("Series 0"));
		// The tail is summarised rather than read out in full.
		assert.ok(!label.includes("Series 8"));
	});

	it("only mentions axes that carry a visible series", () => {
		const label = describeChart({
			...base,
			xAxes: [xAxis(), xAxis({ id: "axis-2", name: "Distance" })],
			yAxes: [yAxis(), yAxis({ id: "axis-2", name: "Percent" })],
		});

		assert.ok(label.includes("Time"));
		assert.ok(!label.includes("Distance"));
		assert.ok(!label.includes("Percent"));
	});

	it("resolves the x axis through the series' dataset", () => {
		// The series does not reference an x axis itself — its dataset does.
		const label = describeChart({
			...base,
			datasets: [dataset({ xAxisId: "axis-2" })],
			xAxes: [xAxis(), xAxis({ id: "axis-2", name: "Distance" })],
		});

		assert.ok(label.includes("Distance"));
		assert.ok(!label.includes("Time"));
	});

	it("formats a date axis as a date", () => {
		const t0 = Math.floor(new Date(2026, 0, 1).getTime() / 1000);
		const label = describeChart({
			...base,
			xAxes: [xAxis({ xMode: "date", min: t0, max: t0 + 86400 })],
		});

		// A raw epoch second count would be useless read aloud.
		assert.ok(!label.includes(String(t0)));
	});

	it("names an unlabelled axis by orientation", () => {
		const label = describeChart({
			...base,
			xAxes: [xAxis({ name: "" })],
			yAxes: [yAxis({ name: "" })],
		});

		assert.ok(label.includes("Horizontal axis from"));
		assert.ok(label.includes("Vertical axis from"));
	});

	it("reports a non-finite bound instead of announcing Infinity", () => {
		const label = describeChart({
			...base,
			yAxes: [yAxis({ min: Number.NEGATIVE_INFINITY, max: Number.NaN })],
		});

		assert.ok(label.includes("from unknown to unknown"));
		assert.ok(!label.includes("Infinity"));
		assert.ok(!label.includes("NaN"));
	});

	it("keeps long floats short", () => {
		const label = describeChart({
			...base,
			yAxes: [yAxis({ min: 0.123456789012, max: 1234.56789012 })],
		});

		assert.ok(!label.includes("0.123456789012"));
		assert.ok(label.includes("0.123457"));
	});

	it("does not round a narrow axis away to zero", () => {
		// toLocaleString defaults to three fraction digits, which would turn a
		// microscopic range into "0 to 0" and make the label useless.
		const label = describeChart({
			...base,
			yAxes: [yAxis({ min: 0.000123, max: 0.000456 })],
		});

		assert.ok(label.includes("0.000123"));
		assert.ok(label.includes("0.000456"));
	});
});

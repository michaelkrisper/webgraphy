import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
	firstFreeYAxisSlot,
	ownsYAxisRow,
	usedYAxes,
	yAxisSlot,
} from "../yAxisSlots.js";

const s = (id, yAxisId, name, lineColor) => ({
	id,
	yAxisId,
	name,
	yColumn: `col-${id}`,
	lineColor,
});

describe("yAxisSlots", () => {
	it("parses the slot number from an axis id", () => {
		assert.equal(yAxisSlot("axis-7"), 7);
		assert.equal(yAxisSlot("bogus"), 1);
	});

	it("lists only used axes by slot, titled like the chart", () => {
		const series = [
			s("a", "axis-3", "Wind", "#0f0"),
			s("b", "axis-1", "Temp", "#f00"),
			s("c", "axis-1", "", "#00f"),
			s("d", "axis-1", "Dew", "#f00"),
		];
		assert.deepEqual(usedYAxes(series), [
			{
				slot: 1,
				id: "axis-1",
				title: "Temp / col-c / Dew",
				colors: ["#f00", "#00f"],
			},
			{ slot: 3, id: "axis-3", title: "Wind", colors: ["#0f0"] },
		]);
	});

	it("titles an axis by its custom title where it has one", () => {
		const series = [
			s("a", "axis-1", "Temp", "#f00"),
			s("b", "axis-2", "Wind", "#0f0"),
		];
		assert.deepEqual(
			usedYAxes(series, [
				{ id: "axis-1", title: "Air" },
				{ id: "axis-2", title: undefined },
			]).map((a) => a.title),
			["Air", "Wind"],
		);
	});

	it("finds the first free slot, or null when all nine are used", () => {
		assert.equal(firstFreeYAxisSlot([]), 1);
		assert.equal(
			firstFreeYAxisSlot([{ yAxisId: "axis-1" }, { yAxisId: "axis-3" }]),
			2,
		);
		const full = Array.from({ length: 9 }, (_, i) => ({
			yAxisId: `axis-${i + 1}`,
		}));
		assert.equal(firstFreeYAxisSlot(full), null);
	});

	it("gives axis controls to the first row on each axis only", () => {
		const series = [
			{ id: "a", yAxisId: "axis-2" },
			{ id: "b", yAxisId: "axis-1" },
			{ id: "c", yAxisId: "axis-2" },
		];
		assert.equal(ownsYAxisRow(series, series[0]), true);
		assert.equal(ownsYAxisRow(series, series[1]), true);
		assert.equal(ownsYAxisRow(series, series[2]), false);
		// A row not (yet) in the list owns its axis.
		assert.equal(ownsYAxisRow(series, { id: "z", yAxisId: "axis-5" }), true);
	});
});

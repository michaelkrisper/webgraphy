import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { near } from "../../__tests__/assertions.js";
import { secureRandom } from "../../utils/random.js";
import {
	generateDemoDataset,
	getDemoAppState,
	RESOLUTION_SECONDS,
} from "../demoData.js";

const [TIME, TEMPERATURE, HUMIDITY, SOLAR, WIND] = [0, 1, 2, 3, 4];
const midnight = new Date(2024, 0, 1).getTime();
const NOON = (12 * 3600) / RESOLUTION_SECONDS;

/** Every random number is `value` from here on. */
function randomIs(value) {
	mock.method(crypto, "getRandomValues", (values) =>
		values.fill(value * 2 ** 32),
	);
	// Numbers are drawn ahead: use up the ones from before.
	for (let i = 0; i < 1024; i++) secureRandom();
}
const at = (dataset, column, row) =>
	dataset.data[column].refPoint + dataset.data[column].data[row];

describe("the demo dataset", () => {
	beforeEach(() => mock.timers.enable({ apis: ["Date"], now: midnight }));
	afterEach(() => {
		mock.timers.reset();
		mock.restoreAll();
	});

	it("is a week of weather, minute by minute", () => {
		const dataset = generateDemoDataset();
		assert.equal(dataset.rowCount, 10_000);
		assert.equal(dataset.columns.length, 5);
		assert.equal(dataset.columns[TIME], dataset.xAxisColumn);
		assert.equal(dataset.demo, true);
		assert.equal(at(dataset, TIME, 0), midnight / 1000);
		assert.equal(
			at(dataset, TIME, 9_999),
			midnight / 1000 + 9_999 * RESOLUTION_SECONDS,
		);
	});

	it("states the bounds its data has, within what weather can do", () => {
		const dataset = generateDemoDataset(500);
		for (const { data, refPoint, bounds } of dataset.data) {
			assert.equal(data.length, 500);
			near(bounds.min, Math.min(...data) + refPoint, 1);
			near(bounds.max, Math.max(...data) + refPoint, 1);
		}
		const { bounds } = dataset.data[HUMIDITY];
		assert.ok(bounds.min >= 0 && bounds.max <= 100);
		assert.ok(dataset.data[SOLAR].bounds.min >= 0);
		assert.ok(dataset.data[WIND].bounds.min >= 0);
	});

	it("has dark nights, clouds by day and gusts of wind", () => {
		randomIs(0.5);
		const calm = generateDemoDataset(1440);
		near(at(calm, TEMPERATURE, 0), 5);
		assert.equal(at(calm, SOLAR, 0), 0);
		assert.ok(at(calm, SOLAR, NOON) > 0);
		randomIs(0.99);
		const rough = generateDemoDataset(1440);
		near(at(rough, SOLAR, NOON), at(calm, SOLAR, NOON) * 0.3, 1);
		assert.ok(at(rough, WIND, NOON) > at(calm, WIND, NOON) + 8);
	});

	it("is plotted as lines on three axes", () => {
		const dataset = generateDemoDataset(10);
		const { yAxes, series } = getDemoAppState(dataset);
		assert.deepEqual(
			yAxes.map((a) => a.name),
			["Temp & Hum", "Solar", "Wind"],
		);
		assert.deepEqual(
			series.map((s) => s.yColumn),
			dataset.columns.slice(1),
		);
		for (const s of series) {
			assert.equal(s.sourceId, dataset.id);
			// 10,000 markers would merge into a solid rope.
			assert.equal(s.pointStyle, "none");
			assert.notEqual(s.lineStyle, "none");
		}
	});
});

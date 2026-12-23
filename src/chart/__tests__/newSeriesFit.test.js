import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { fitForNewSeries } from "../newSeriesFit.js";

const col = (min, max) => ({
	isFloat64: false,
	refPoint: 0,
	bounds: { min, max },
	data: new Float32Array(0),
});

const weather = {
	id: "weather",
	name: "weather",
	columns: ["t", "temp", "hum"],
	data: [col(0, 1000), col(-5, 30), col(20, 100)],
	rowCount: 10,
	xAxisColumn: "t",
	xAxisId: "axis-1",
};
const pressure = {
	id: "pressure",
	name: "pressure",
	columns: ["time", "p"],
	data: [col(5000, 6000), col(1000, 1020)],
	rowCount: 10,
	xAxisColumn: "time",
	xAxisId: "axis-2",
};
const byId = new Map([
	[weather.id, weather],
	[pressure.id, pressure],
]);

const series = (id, sourceId, yColumn, yAxisId) => ({
	id,
	sourceId,
	yColumn,
	yAxisId,
	name: yColumn,
	pointStyle: "none",
	pointColor: "#000",
	lineStyle: "solid",
	lineColor: "#000",
});

const yAxes = Array.from({ length: 9 }, (_, i) => ({
	id: `axis-${i + 1}`,
	min: 0,
	max: 100,
}));

describe("fitForNewSeries", () => {
	const temp = series("s1", "weather", "temp", "axis-1");

	it("does nothing when no series was added or rebound", () => {
		assert.deepEqual(fitForNewSeries([temp], [temp], byId, yAxes), {
			x: {},
			y: {},
		});
		assert.deepEqual(fitForNewSeries([temp], [], byId, yAxes), { x: {}, y: {} });
	});

	it("fits the fresh y axis and fresh x axis of a series added to a non-empty chart", () => {
		const p = series("s2", "pressure", "p", "axis-5");
		const { x, y } = fitForNewSeries([temp], [temp, p], byId, yAxes);
		// 1000..1020 padded by 5% of the span (1) each side.
		assert.deepEqual(y, { "axis-5": { min: 999, max: 1021 } });
		assert.deepEqual(x, { "axis-2": { min: 4950, max: 6050 } });
	});

	it("fits every new series of a multi-column import, not only the last", () => {
		const hum = series("s2", "weather", "hum", "axis-2");
		const p = series("s3", "pressure", "p", "axis-3");
		const { y } = fitForNewSeries([temp], [temp, hum, p], byId, yAxes);
		assert.deepEqual(Object.keys(y).sort(), ["axis-2", "axis-3"]);
	});

	it("leaves an in-use axis alone when the new data is already in view", () => {
		const zoomed = yAxes.map((a) =>
			a.id === "axis-1" ? { ...a, min: 10, max: 20 } : a,
		);
		const hum = series("s2", "weather", "hum", "axis-1");
		const { x, y } = fitForNewSeries([temp], [temp, hum], byId, zoomed);
		assert.deepEqual(y, {});
		// The dataset's x axis was already in use: also untouched.
		assert.deepEqual(x, {});
	});

	it("widens an unzoomed in-use axis so partly clipped new data fits", () => {
		const fitted = yAxes.map((a) =>
			a.id === "axis-1" ? { ...a, min: -10, max: 40 } : a,
		);
		const hum = series("s2", "weather", "hum", "axis-1");
		const { y } = fitForNewSeries([temp], [temp, hum], byId, fitted);
		assert.deepEqual(y, { "axis-1": { min: -10, max: 104 } });
	});

	it("keeps a zoomed in-use axis when new data is only partly clipped", () => {
		const zoomed = yAxes.map((a) =>
			a.id === "axis-1" ? { ...a, min: 0, max: 25 } : a,
		);
		const hum = series("s2", "weather", "hum", "axis-1");
		const { y } = fitForNewSeries([temp], [temp, hum], byId, zoomed);
		assert.deepEqual(y, {});
	});

	it("widens an in-use axis only as far as needed when the new data is off-screen", () => {
		const p = series("s2", "pressure", "p", "axis-1");
		const { y } = fitForNewSeries([temp], [temp, p], byId, yAxes);
		assert.deepEqual(y, { "axis-1": { min: 0, max: 1021 } });
	});

	it("fits an axis freed by a dataset removed in the same step", () => {
		// The demo is replaced: its series are still in prev, its dataset is gone.
		const onlyPressure = new Map([[pressure.id, pressure]]);
		const p = series("s2", "pressure", "p", "axis-1");
		const { y } = fitForNewSeries([temp], [p], onlyPressure, yAxes);
		assert.deepEqual(y, { "axis-1": { min: 999, max: 1021 } });
	});

	it("pads a log axis in scale space and ignores non-positive values", () => {
		const logCol = (values) => ({
			isFloat64: false,
			refPoint: 0,
			bounds: { min: Math.min(...values), max: Math.max(...values) },
			data: new Float32Array(values),
		});
		const ds = {
			id: "lg",
			name: "lg",
			columns: ["t", "a", "b"],
			data: [logCol([0, 1, 2]), logCol([1, 10, 1000]), logCol([-3, 2, 5000])],
			rowCount: 3,
			xAxisColumn: "t",
			xAxisId: "axis-1",
		};
		const a = series("a", "lg", "a", "axis-3");
		const b = series("b", "lg", "b", "axis-3");
		const logAxes = yAxes.map((ax) =>
			ax.id === "axis-3" ? { ...ax, min: 0.8, max: 1200, scale: "log" } : ax,
		);
		const { y } = fitForNewSeries([a], [a, b], new Map([[ds.id, ds]]), logAxes);
		assert.equal(y["axis-3"].min, 0.8);
		assert.ok(y["axis-3"].max > 5000);

		const fresh = fitForNewSeries([], [b], new Map([[ds.id, ds]]), logAxes).y[
			"axis-3"
		];
		assert.ok(fresh.min > 0);
		assert.ok(fresh.min < 2);
	});

	it("widens a shared x axis for a joining dataset, unless zoomed in", () => {
		// "later" joins weather's x axis 1 (0..1000, fitted to 0..1000).
		const later = {
			...pressure,
			id: "later",
			data: [col(500, 1500), col(1000, 1020)],
			xAxisId: "axis-1",
		};
		const ids = new Map([...byId, [later.id, later]]);
		const p = series("s2", "later", "p", "axis-2");
		const xAxes = [{ id: "axis-1", min: 0, max: 1000 }];
		const { x } = fitForNewSeries([temp], [temp, p], ids, yAxes, xAxes);
		assert.deepEqual(x, { "axis-1": { min: 0, max: 1550 } });

		const zoomed = [{ id: "axis-1", min: 100, max: 600 }];
		assert.deepEqual(
			fitForNewSeries([temp], [temp, p], ids, yAxes, zoomed).x,
			{},
		);
	});

	it("refits the axis of a series rebound to another column", () => {
		const rebound = { ...temp, yColumn: "hum" };
		const { y } = fitForNewSeries([temp], [rebound], byId, yAxes);
		assert.deepEqual(y, { "axis-1": { min: 16, max: 104 } });
	});
});

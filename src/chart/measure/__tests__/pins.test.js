import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { computeSnap } from "../../crosshair/computeSnap.js";
import { addPin, NO_PINS, pinFromSnap, removePin } from "../pins.js";

const PADDING = { top: 10, right: 10, bottom: 10, left: 10 };
const WIDTH = 310;
const HEIGHT = 110;
const CHART_W = WIDTH - PADDING.left - PADDING.right;

function meta(x, y, xs, ys, refX = 0) {
	return {
		series: {
			id: "s1",
			name: "Temp",
			yColumn: "t",
			sourceId: "ds-1",
			yAxisId: "axis-1",
			lineColor: "#f00",
			lineStyle: "dashed",
			pointStyle: "circle",
		},
		ds: { id: "ds-1" },
		axis: { id: "axis-1", min: 0, max: 100, ...y },
		xAxis: {
			id: "axis-1",
			min: 0,
			max: 10,
			xMode: "numeric",
			...x,
		},
		xIdx: 0,
		yIdx: 1,
		xCol: { data: Float32Array.from(xs), refPoint: refX },
		yCol: { data: Float32Array.from(ys), refPoint: 0 },
	};
}

const at = (sx, seriesMetadata) => {
	const snap = computeSnap({
		pos: { x: sx, y: 50 },
		seriesMetadata,
		xAxisNameById: { "axis-1": "Time" },
		width: WIDTH,
		height: HEIGHT,
		padding: PADDING,
	});
	return snap && pinFromSnap(snap);
};

describe("pinFromSnap", () => {
	it("inverts a linear x axis and snaps to the nearest sample", () => {
		const m = meta({}, {}, [0, 2, 4, 6, 8, 10], [0, 20, 40, 60, 80, 100]);
		// 3.4 on a 0..10 axis: nearest sample is x = 4.
		const pin = at(PADDING.left + 0.34 * CHART_W, [m]);
		assert.equal(pin?.x, 4);
		assert.equal(pin?.xAxisId, "axis-1");
		assert.equal(pin?.points.length, 1);
		assert.partialDeepStrictEqual(pin?.points[0], {
			seriesId: "s1",
			label: "Temp",
			x: 4,
			y: 40,
			xLabel: "4",
			lineStyle: "dashed",
		});
	});

	it("inverts a log x axis in log space", () => {
		const m = meta(
			{ min: 1, max: 1000, scale: "log" },
			{ min: 1, max: 1000, scale: "log" },
			[1, 10, 100, 1000],
			[1, 10, 100, 1000],
		);
		// One third of the way across 1..1000 (log) is x = 10; on a linear
		// mapping it would be ~334, whose nearest sample is 100.
		const pin = at(PADDING.left + CHART_W / 3 + 2, [m]);
		assert.equal(pin?.x, 10);
		assert.equal(pin?.points[0].y, 10);
		// 40 is nearer 10 by value but nearer 100 in log space.
		const pin2 = at(PADDING.left + (Math.log10(40) / 3) * CHART_W, [m]);
		assert.equal(pin2?.x, 100);
	});

	it("keeps the full value of offset (refPoint) columns", () => {
		const ref = 1_700_000_000;
		const m = meta(
			{ min: ref, max: ref + 10, xMode: "date" },
			{},
			[0, 5, 10],
			[1, 2, 3],
			ref,
		);
		const pin = at(PADDING.left + CHART_W / 2, [m]);
		assert.equal(pin?.x, ref + 5);
	});

	it("returns null without series", () => {
		assert.equal(at(100, []), null);
	});
});

describe("addPin / removePin", () => {
	const pin = (x) => ({ xAxisId: "axis-1", x, points: [] });

	it("sets A first, then B, and later clicks move B", () => {
		const one = addPin(NO_PINS, pin(1));
		assert.deepEqual(one, { a: pin(1), b: null });
		const two = addPin(one, pin(2));
		assert.deepEqual(two, { a: pin(1), b: pin(2) });
		assert.deepEqual(addPin(two, pin(3)), { a: pin(1), b: pin(3) });
	});

	it("promotes B when A is removed", () => {
		const both = { a: pin(1), b: pin(2) };
		assert.deepEqual(removePin(both, "a"), { a: pin(2), b: null });
		assert.deepEqual(removePin(both, "b"), { a: pin(1), b: null });
	});
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { setDisplayLocale } from "../../../utils/displayFormat.js";
import {
	buildReadout,
	DASH,
	formatDuration,
	formatNumber,
	formatRatio,
	formatSlope,
} from "../measureFormat.js";

describe("formatNumber", () => {
	it("rounds to six significant digits and signs deltas", () => {
		assert.equal(formatNumber(1234.56789), "1,234.57");
		assert.equal(formatNumber(2.5, true), "+2.5");
		assert.equal(formatNumber(-2.5, true), "-2.5");
		assert.equal(formatNumber(0, true), "0");
	});

	it("switches to exponent form for tiny and huge magnitudes", () => {
		assert.equal(formatNumber(0.0000123), "1.23e-5");
		assert.equal(formatNumber(2e13, true), "+2e+13");
	});

	it("shows a dash for non-finite values", () => {
		assert.equal(formatNumber(Number.NaN), DASH);
		assert.equal(formatNumber(Infinity), DASH);
	});
});

describe("formatDuration", () => {
	it("formats sub-second, seconds, minutes, hours and days", () => {
		assert.equal(formatDuration(0.25), "+250 ms");
		assert.equal(formatDuration(42.5), "+42.5 s");
		assert.equal(formatDuration(303), "+5m 03s");
		assert.equal(formatDuration(2 * 3600 + 5 * 60 + 7), "+2h 05m 07s");
		assert.equal(
			formatDuration(3 * 86400 + 4 * 3600 + 5 * 60 + 9),
			"+3d 04h 05m",
		);
	});

	it("keeps the sign of a backwards span", () => {
		assert.equal(formatDuration(-90), "-1m 30s");
		assert.equal(formatDuration(0), "0 ms");
	});
});

describe("in the display locale", () => {
	it("uses German separators for a German browser", () => {
		setDisplayLocale("de-DE");
		try {
			assert.equal(formatNumber(1234.56789), "1.234,57");
			assert.equal(formatNumber(2.5, true), "+2,5");
			assert.equal(formatNumber(0.0000123), "1,23e-5");
			assert.equal(formatDuration(42.5), "+42,5 s");
			assert.equal(formatDuration(0.0125), "+12,5 ms");
		} finally {
			setDisplayLocale("en-US");
		}
	});
});

describe("formatSlope", () => {
	it("divides on numeric axes", () => {
		assert.equal(formatSlope(10, 4, false), "+2.5");
		assert.equal(formatSlope(-3, 2, false), "-1.5");
	});

	it("uses the largest time unit the span covers on date axes", () => {
		assert.equal(formatSlope(6, 3 * 3600, true), "+2/h");
		assert.equal(formatSlope(1, 30, true), "+0.0333333/s");
		assert.equal(formatSlope(10, 2 * 86400, true), "+5/d");
		assert.equal(formatSlope(5, 300, true), "+1/min");
	});

	it("is undefined for a zero span", () => {
		assert.equal(formatSlope(1, 0, false), DASH);
		assert.equal(formatSlope(1, 0, true), DASH);
	});
});

describe("formatRatio", () => {
	it("is B / A for positive values only", () => {
		assert.equal(formatRatio(10, 1000), "×100");
		assert.equal(formatRatio(4, 1), "×0.25");
		assert.equal(formatRatio(0, 5), DASH);
		assert.equal(formatRatio(-1, 5), DASH);
	});
});

const point = (over) => ({
	seriesId: "s1",
	label: "Temp",
	color: "#f00",
	lineStyle: "solid",
	pointStyle: "circle",
	xAxisId: "axis-1",
	yAxisId: "axis-1",
	x: 0,
	y: 0,
	xLabel: "0",
	...over,
});

const pin = (...points) => ({
	xAxisId: "axis-1",
	x: points[0]?.x ?? 0,
	points,
});

describe("buildReadout", () => {
	const xAxes = [{ id: "axis-1", xMode: "numeric" }];
	const yAxes = [{ id: "axis-1" }, { id: "axis-2", scale: "log" }];
	const names = { "axis-1": "Time" };

	it("shows only A values before B is set", () => {
		const r = buildReadout(
			pin(point({ x: 2, y: 5, xLabel: "2" })),
			null,
			xAxes,
			yAxes,
			names,
		);
		assert.equal(r.hasB, false);
		assert.deepEqual(r.xRows, [{ xAxisId: "axis-1", name: "Time", a: "2" }]);
		assert.partialDeepStrictEqual(r.seriesRows[0], { label: "Temp", a: "5" });
		assert.equal(r.seriesRows[0].delta, undefined);
	});

	it("computes Δx, Δy and slope per series", () => {
		const r = buildReadout(
			pin(point({ x: 2, y: 5, xLabel: "2" })),
			pin(point({ x: 6, y: 13, xLabel: "6" })),
			xAxes,
			yAxes,
			names,
		);
		assert.partialDeepStrictEqual(r.xRows[0], { a: "2", b: "6", delta: "+4" });
		assert.partialDeepStrictEqual(r.seriesRows[0], {
			a: "5",
			b: "13",
			delta: "+8",
			slope: "+2",
		});
		assert.equal(r.showRatio, false);
	});

	it("shows durations on date axes", () => {
		const r = buildReadout(
			pin(point({ x: 0, y: 0 })),
			pin(point({ x: 7200, y: 4 })),
			[{ id: "axis-1", xMode: "date" }],
			yAxes,
			names,
		);
		assert.equal(r.xRows[0].delta, "+2h 00m 00s");
		assert.equal(r.seriesRows[0].slope, "+2/h");
	});

	it("adds the ratio on log axes and groups series by y axis", () => {
		const a = pin(
			point({ seriesId: "lin1", y: 1 }),
			point({ seriesId: "log", yAxisId: "axis-2", y: 10 }),
			point({ seriesId: "lin2", y: 2 }),
		);
		const b = pin(
			point({ seriesId: "lin1", x: 1, y: 3 }),
			point({ seriesId: "log", yAxisId: "axis-2", x: 1, y: 1000 }),
			point({ seriesId: "lin2", x: 1, y: 2 }),
		);
		const r = buildReadout(a, b, xAxes, yAxes, names);
		assert.deepEqual(
			r.seriesRows.map((s) => s.seriesId),
			["lin1", "lin2", "log"],
		);
		assert.equal(r.showRatio, true);
		assert.equal(r.seriesRows[2].ratio, "×100");
		assert.equal(r.seriesRows[0].ratio, undefined);
	});

	it("leaves deltas empty for a series missing from one pin or categorical", () => {
		const r = buildReadout(
			pin(point({ seriesId: "s1" }), point({ seriesId: "cat", valueLabel: "lo" })),
			pin(
				point({ seriesId: "s2", x: 1 }),
				point({ seriesId: "cat", x: 1, y: 1, valueLabel: "hi" }),
			),
			xAxes,
			yAxes,
			names,
		);
		const byId = Object.fromEntries(r.seriesRows.map((s) => [s.seriesId, s]));
		assert.partialDeepStrictEqual(byId.s1, { b: DASH });
		assert.partialDeepStrictEqual(byId.s2, { a: DASH, b: "0" });
		assert.partialDeepStrictEqual(byId.cat, { a: "lo", b: "hi" });
		for (const id of ["s1", "s2", "cat"]) {
			assert.equal(byId[id].delta, undefined);
		}
	});
});

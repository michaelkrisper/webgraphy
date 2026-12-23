import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { near } from "../../__tests__/assertions.js";

import {
	calcLogTicks,
	calcYAxisTicks,
	formatAxisLabel,
	formatLogTickLabel,
	LOG_TICK_PRECISION,
} from "../axisCalculations.js";
import {
	axisFraction,
	axisValueAt,
	fromScale,
	logSafeRange,
	mapRangeInScale,
	padRange,
	positiveBounds,
	toScale,
} from "../axisScale.js";

describe("axisScale", () => {
	it("maps to and from log10 scale space", () => {
		near(toScale(1000, true), 3);
		near(fromScale(-2, true), 0.01);
		assert.equal(toScale(0, true), NaN);
		assert.equal(toScale(-5, true), NaN);
		assert.equal(toScale(-5, false), -5);
		assert.equal(fromScale(7, false), 7);
	});

	it("clamps log exponents so ranges stay finite and positive", () => {
		assert.equal(fromScale(1e6, true), 1e300);
		assert.equal(fromScale(-1e6, true), 1e-300);
	});

	it("round-trips value -> fraction -> value on a log axis", () => {
		for (const v of [0.003, 1, 42, 999, 1e5]) {
			const f = axisFraction(v, 1e-3, 1e6, true);
			near(axisValueAt(f, 1e-3, 1e6, true), v, 9);
		}
		// Decades are evenly spaced.
		near(axisFraction(10, 1, 1000, true), 1 / 3);
		near(axisFraction(100, 1, 1000, true), 2 / 3);
		assert.equal(axisFraction(0, 1, 1000, true), NaN);
	});

	it("keeps the linear fraction exact", () => {
		assert.equal(axisFraction(25, 0, 100, false), 0.25);
		assert.equal(axisValueAt(0.25, 0, 100, false), 25);
	});

	it("applies range operations in scale space", () => {
		const r = mapRangeInScale(1, 100, true, (lo, hi) => ({
			min: lo + 1,
			max: hi + 1,
		}));
		near(r.min, 10);
		near(r.max, 1000);
		assert.deepEqual(
			mapRangeInScale(1, 100, false, (lo, hi) => ({ min: lo + 1, max: hi + 1 })),
			{ min: 2, max: 101 },
		);
	});

	it("pads log ranges by a constant factor and keeps them positive", () => {
		const r = padRange(1, 1000, 0.05, true);
		near(r.min, 10 ** -0.15);
		near(r.max, 10 ** 3.15);
		assert.deepEqual(padRange(0, 100, 0.05, false), { min: -5, max: 105 });
	});

	it("derives a log-safe range", () => {
		assert.deepEqual(logSafeRange(2, 50, null), { min: 2, max: 50 });
		const fit = logSafeRange(-10, 50, { min: 1, max: 100 });
		assert.ok(fit.min > 0);
		assert.ok(fit.min < 1);
		assert.ok(fit.max > 100);
		assert.deepEqual(logSafeRange(0, 50, null), { min: 0.05, max: 50 });
		assert.deepEqual(logSafeRange(-5, -1, null), { min: 1, max: 100 });
	});

	it("finds the positive bounds of a refPoint-offset column", () => {
		const data = new Float32Array([-12, -10, -9.5, 0, 40]);
		// Absolute values: -2, 0, 0.5, 10, 50.
		assert.deepEqual(positiveBounds(data, 10), { min: 0.5, max: 50 });
		assert.equal(positiveBounds(new Float32Array([-1, 0]), 0), null);
		assert.deepEqual(positiveBounds(new Float32Array([1, Number.NaN, 3]), 0), {
			min: 1,
			max: 3,
		});
	});
});

describe("calcLogTicks", () => {
	it("labels every decade with 2..9 minors when there is room", () => {
		const t = calcLogTicks(1, 1000, 200, 30);
		assert.equal(t.precision, LOG_TICK_PRECISION);
		assert.deepEqual(t.ticks, [1, 10, 100, 1000]);
		assert.ok(t.minorTicks.includes(2));
		assert.ok(t.minorTicks.includes(900));
		assert.ok(!t.minorTicks.includes(10));
		assert.equal(t.minorTicks.length, 3 * 8);
	});

	it("adds 2 and 5 labels when decades are wide", () => {
		const t = calcLogTicks(1, 100, 400, 30);
		assert.deepEqual(t.ticks, [1, 2, 5, 10, 20, 50, 100]);
		assert.ok(t.minorTicks.includes(3));
		assert.ok(!t.minorTicks.includes(5));
	});

	it("produces exact decimal ticks below 1", () => {
		const t = calcLogTicks(0.001, 1, 400, 30);
		assert.ok(t.ticks.includes(0.001));
		assert.ok(t.ticks.includes(0.002));
		assert.ok(t.ticks.includes(0.05));
	});

	it("falls back to sparse decades across many decades", () => {
		const t = calcLogTicks(1e-20, 1e20, 300, 30);
		// 40 decades in 300px: every 5th decade labelled.
		assert.equal(t.actualStep, 5);
		for (const v of t.ticks) {
			assert.equal(Math.abs(Math.round(Math.log10(v)) % 5), 0);
		}
		assert.ok(t.ticks.includes(1));
		assert.ok(t.ticks.length <= 11);
		// Skipped decades become minor ticks while they are >= 4px apart.
		assert.ok(t.minorTicks.includes(10));
	});

	it("uses linear nice ticks inside a single decade", () => {
		const t = calcLogTicks(2.1, 4.9, 300, 30);
		assert.ok(t.precision >= 0);
		assert.ok(t.ticks.length >= 2);
		assert.equal(
			t.ticks.every((v) => v > 0),
			true,
		);
		assert.deepEqual(t.minorTicks, []);
	});

	it("returns nothing for ranges a log axis cannot show", () => {
		assert.deepEqual(calcLogTicks(0, 10, 300, 30).ticks, []);
		assert.deepEqual(calcLogTicks(-1, 10, 300, 30).ticks, []);
		assert.deepEqual(calcLogTicks(10, 1, 300, 30).ticks, []);
	});

	it("is what calcYAxisTicks returns for a log axis", () => {
		const y = calcYAxisTicks(1, 1000, 200, undefined, undefined, true);
		assert.deepEqual(y.ticks, [1, 10, 100, 1000]);
		assert.ok(y.minorTicks?.length > 0);
		// Categorical axes ignore the log flag.
		assert.deepEqual(calcYAxisTicks(0, 3, 300, 1, 4, true).ticks, [0, 1, 2, 3]);
	});
});

describe("formatLogTickLabel", () => {
	it("prints values near 1 as plain decimals", () => {
		assert.equal(formatLogTickLabel(0.001), "0.001");
		assert.equal(formatLogTickLabel(0.05), "0.05");
		assert.equal(formatLogTickLabel(1), "1");
		assert.equal(formatLogTickLabel(200), "200");
		assert.equal(formatLogTickLabel(1000), "1000");
	});

	it("prints far decades as superscript powers of ten", () => {
		assert.equal(formatLogTickLabel(1e4), "10⁴");
		assert.equal(formatLogTickLabel(1e-5), "10⁻⁵");
		assert.equal(formatLogTickLabel(2e6), "2×10⁶");
		assert.equal(formatLogTickLabel(1e20), "10²⁰");
	});

	it("is selected by the LOG_TICK_PRECISION sentinel", () => {
		assert.equal(formatAxisLabel(1e-6, LOG_TICK_PRECISION), "10⁻⁶");
		assert.equal(formatAxisLabel(0.5, 1), "0.5");
	});
});

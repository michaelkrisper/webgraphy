import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { near } from "../../../__tests__/assertions.js";

import { compileFormula } from "../../formula.js";

/**
 * A non-finite input must not poison running state: before the fix one NaN
 * turned every later row of a rolling/cumulative column into NaN.
 */

const cols = ["Timestamp", "Temp"];

/** Evaluate a single-column stateful formula row by row. */
function run(formula, values) {
	const { evaluate, createContext, error } = compileFormula(formula, cols);
	assert.equal(error, undefined);
	const ctx = createContext?.();
	return values.map((v) => evaluate([v], ctx));
}

describe("stateful functions skip non-finite inputs", () => {
	it("rolling averages the finite values in the window", () => {
		assert.deepEqual(
			run("rolling([Temp], 2)", [1, NaN, 3, 5, 7]),
			[1, 1, 3, 4, 6],
		);
	});

	it("rolling is NaN only while the window holds no finite value", () => {
		const out = run("rolling([Temp], 2)", [NaN, NaN, 4, Infinity, NaN, 2]);
		assert.equal(out[0], NaN);
		assert.equal(out[1], NaN);
		assert.deepEqual(out.slice(2, 4), [4, 4]);
		assert.equal(out[4], NaN);
		assert.equal(out[5], 2);
	});

	it("rollingStd ignores NaN and recovers after it leaves the window", () => {
		const out = run("rollingStd([Temp], 3)", [2, NaN, 4, 6, 8]);
		assert.equal(out[0], 0);
		assert.equal(out[1], 0);
		near(out[2], Math.SQRT2);
		near(out[3], Math.SQRT2);
		near(out[4], 2);
	});

	it("rollingStd stays accurate on large offsets with small spread", () => {
		// Two-pass sample std over the finite values of each trailing window.
		const reference = (data, n) =>
			data.map((_, i) => {
				const w = data.slice(Math.max(0, i - n + 1), i + 1).filter(Number.isFinite);
				if (w.length === 0) return NaN;
				if (w.length < 2) return 0;
				const mean = w.reduce((a, b) => a + b, 0) / w.length;
				const ss = w.reduce((a, b) => a + (b - mean) ** 2, 0);
				return Math.sqrt(ss / (w.length - 1));
			});
		const data = Array.from({ length: 5000 }, (_, i) =>
			i % 97 === 0 ? NaN : 1.7e9 + i * 0.5 + Math.sin(i * 0.7) * 3,
		);
		const out = run("rollingStd([Temp], 25)", data);
		const ref = reference(data, 25);
		assert.equal(out[0], NaN);
		for (let i = 1; i < data.length; i++) {
			assert.ok(Math.abs(out[i] - ref[i]) < 1e-5 * Math.max(1, ref[i]));
		}
	});

	it("rollingMed/Min/Max ignore NaN and are NaN for an all-NaN window", () => {
		const data = [5, NaN, 1, NaN, NaN, 3];
		const med = run("rollingMed([Temp], 2)", data);
		const min = run("rollingMin([Temp], 2)", data);
		const max = run("rollingMax([Temp], 2)", data);
		assert.deepEqual(med.slice(0, 4), [5, 5, 1, 1]);
		assert.deepEqual(min.slice(0, 4), [5, 5, 1, 1]);
		assert.deepEqual(max.slice(0, 4), [5, 5, 1, 1]);
		for (const out of [med, min, max]) {
			assert.equal(out[4], NaN);
			assert.equal(out[5], 3);
		}
	});

	it("cumulative functions carry the last state across NaN", () => {
		assert.deepEqual(run("cumsum([Temp])", [1, NaN, 2, 3]), [1, 1, 3, 6]);
		assert.deepEqual(run("cumprod([Temp])", [2, NaN, 3]), [2, 2, 6]);
		assert.deepEqual(run("cummax([Temp])", [2, NaN, 5, 1]), [2, 2, 5, 5]);
		assert.deepEqual(run("cummin([Temp])", [2, NaN, 1, 4]), [2, 2, 1, 1]);
		assert.equal(run("cumsum([Temp])", [NaN, 4])[0], NaN);
	});

	it("diff is NaN for a gap row and spans the gap afterwards", () => {
		const out = run("diff([Temp])", [10, NaN, 13, 20]);
		assert.equal(out[0], NaN);
		assert.equal(out[1], NaN);
		assert.deepEqual(out.slice(2), [3, 7]);
	});

	it("filter holds its estimate across NaN instead of going NaN", () => {
		const out = run("filter([Temp])", [10, 10, NaN, 10, 10]);
		for (const v of [out[0], out[1], out[3], out[4]]) assert.equal(v, 10);
		assert.equal(out[2], 10);
		assert.deepEqual(run("filter([Temp])", [NaN, 3]), [NaN, 3]);
	});

	it("rollingTime skips NaN values and NaN timestamps", () => {
		const { evaluate, createContext } = compileFormula(
			"rollingTime([Temp], 2)",
			cols,
		);
		const ctx = createContext?.();
		// Row values are [Temp, Timestamp(seconds)].
		assert.equal(evaluate([10, 1000], ctx), 10);
		assert.equal(evaluate([NaN, 1001], ctx), 10);
		// A NaN timestamp used to sit at the queue head and block eviction
		// forever, so the window kept growing.
		assert.equal(evaluate([99, NaN], ctx), NaN);
		assert.equal(evaluate([20, 1002], ctx), 20);
		assert.equal(evaluate([40, 1003], ctx), 30);
		assert.equal(evaluate([60, 1010], ctx), 60);
	});

	it("rollingTime is NaN while its window holds no finite value", () => {
		const { evaluate, createContext } = compileFormula(
			"rollingTime([Temp], 1)",
			cols,
		);
		const ctx = createContext?.();
		assert.equal(evaluate([NaN, 1000], ctx), NaN);
		assert.equal(evaluate([5, 1001], ctx), 5);
		assert.equal(evaluate([NaN, 1005], ctx), NaN);
	});

	it("day buckets ignore NaN values", () => {
		const t = 1600000000000;
		const avg = compileFormula("avgDay([Temp])", cols);
		const sum = compileFormula("sumDay([Temp])", cols);
		const cA = avg.createContext?.();
		const cS = sum.createContext?.();
		assert.equal(avg.evaluate([NaN, t], cA), NaN);
		assert.equal(sum.evaluate([NaN, t], cS), NaN);
		assert.equal(avg.evaluate([4, t], cA), 4);
		assert.equal(sum.evaluate([4, t], cS), 4);
		assert.equal(avg.evaluate([NaN, t], cA), 4);
		assert.equal(avg.evaluate([8, t], cA), 6);
		assert.equal(sum.evaluate([NaN, t], cS), 4);
		assert.equal(sum.evaluate([8, t], cS), 12);
	});
});

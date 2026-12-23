import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { compileFormula } from "../compile.js";

const COLS = ["Timestamp", "a", "b"];

/** Compile against COLS and evaluate a single row given by column name. */
function run(formula, row = {}) {
	const res = compileFormula(formula, COLS);
	assert.equal(res.error, undefined);
	const values = res.usedColumnIndices.map((i) => row[COLS[i]] ?? NaN);
	return res.evaluate(values, res.createContext?.());
}

describe("compileFormula — operators", () => {
	for (const [f, expected] of [
		["7 + 2", 9],
		["7 - 2", 5],
		["7 * 2", 14],
		["7 / 2", 3.5],
		["-7 % 3", 2],
		["2 ^ 10", 1024],
		["3 == 3", 1],
		["3 != 3", 0],
		["2 < 3", 1],
		["2 > 3", 0],
		["3 <= 3", 1],
		["2 >= 3", 0],
	])
		it(`${f} = ${expected}`, () => {
			assert.equal(run(f), expected);
		});

	it("respects precedence and parentheses", () => {
		assert.equal(run("1 + 2 * 3"), 7);
		assert.equal(run("(1 + 2) * 3"), 9);
		assert.equal(run("2 * 3 ^ 2"), 18);
	});

	it("applies unary minus and logical not", () => {
		assert.equal(run("-[a]", { a: 4 }), -4);
		assert.equal(run("--[a]", { a: 4 }), 4);
		assert.equal(run("![a]", { a: 0 }), 1);
		assert.equal(run("![a]", { a: 5 }), 0);
		assert.equal(run("![a]", { a: NaN }), 1);
	});

	it("&& and || return an operand, treating 0 and NaN as false", () => {
		assert.equal(run("[a] && [b]", { a: 2, b: 3 }), 3);
		assert.equal(run("[a] && [b]", { a: 0, b: 3 }), 0);
		assert.equal(run("[a] || [b]", { a: 2, b: 3 }), 2);
		assert.equal(run("[a] || [b]", { a: NaN, b: 3 }), 3);
	});

	it("propagates NaN through arithmetic", () => {
		assert.equal(run("[a] + 1", { a: NaN }), NaN);
	});

	it("evaluates constants and nested function calls", () => {
		assert.equal(run("round(pi * 100)"), 314);
		assert.equal(run("max(abs([a]), sqrt([b]))", { a: -2, b: 9 }), 3);
	});

	it("handles deeply nested expressions without overflowing the stack", () => {
		const depth = 200;
		const f = `${"(".repeat(depth)}1${" + 1)".repeat(depth)}`;
		assert.equal(run(f), depth + 1);
	});
});

describe("compileFormula — column binding", () => {
	it("only reads the columns the formula references, in first-use order", () => {
		const res = compileFormula("[b] - [a] + [b]", COLS);
		assert.deepEqual(res.usedColumnIndices, [2, 1]);
		assert.equal(res.evaluate([10, 4]), 16);
	});

	it("binds a duplicated column name to its first occurrence", () => {
		const res = compileFormula("[a]", ["a", "a"]);
		assert.deepEqual(res.usedColumnIndices, [0]);
	});

	it("argument-less aggregates span every non-time column", () => {
		const res = compileFormula("sum()", COLS);
		assert.equal(res.error, undefined);
		assert.deepEqual(res.usedColumnIndices.map((i) => COLS[i]).sort(), [
			"a",
			"b",
		]);
		const vals = res.usedColumnIndices.map((i) => ({ a: 2, b: 5 })[COLS[i]]);
		assert.equal(res.evaluate(vals), 7);
	});

	it("reuses an already-referenced column for argument-less aggregates", () => {
		const res = compileFormula("[a] + avg()", COLS);
		assert.deepEqual(res.usedColumnIndices, [1, 2]);
		assert.equal(res.evaluate([2, 4]), 5);
	});

	it("time-based functions fall back to column 0 when no time/date column exists", () => {
		const res = compileFormula("avg2s([y])", ["t", "y"]);
		assert.equal(res.error, undefined);
		assert.deepEqual(res.usedColumnIndices, [1, 0]);
	});

	it("picks a column named like a date for time-based functions", () => {
		const res = compileFormula("avg2s([y])", ["x", "y", "Date"]);
		assert.deepEqual(res.usedColumnIndices, [1, 2]);
	});

	it("does not double-bind the time column when the formula also references it", () => {
		const res = compileFormula("[Timestamp] + avg2s([a])", COLS);
		assert.deepEqual(res.usedColumnIndices, [0, 1]);
	});

	it("gives every stateful call its own context slot", () => {
		const res = compileFormula("lag([a], 1) + lag([a], 1)", COLS);
		const ctx = res.createContext?.();
		res.evaluate([1], ctx);
		assert.equal(res.evaluate([2], ctx), 2);
	});
});

describe("compileFormula — errors", () => {
	it("reports an unknown column with its position", () => {
		const res = compileFormula("1 + [nope]", COLS);
		assert.match(res.error, /nope/);
		assert.equal(res.evaluate([]), NaN);
		assert.deepEqual(res.usedColumnIndices, []);
	});

	it("reports mismatched parentheses with a position", () => {
		const res = compileFormula("(1 + 2", COLS);
		assert.match(res.error, /parenthes/i);
		assert.equal(typeof res.errorPos, "number");
	});

	it("reports an unknown function", () => {
		const res = compileFormula("bogus(1)", COLS);
		assert.notEqual(res.error, undefined);
		assert.equal(res.evaluate([]), NaN);
	});

	it("rejects a dangling operator", () => {
		assert.notEqual(compileFormula("1 +", COLS).error, undefined);
	});

	it("returns a usable context factory even on error", () => {
		const res = compileFormula(")", COLS);
		assert.notEqual(res.error, undefined);
		assert.deepEqual(res.createContext?.(), {});
	});
});

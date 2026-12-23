import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { near } from "../../__tests__/assertions.js";

import {
	compileFormula,
	evaluateFormulaSync,
	matchRegressionFormula,
} from "../formula.js";
import { FUNCTIONS } from "../formulaFunctions.js";

describe("compileFormula", () => {
	const columns = ["Timestamp", "Temp", "Hum", "Press"];

	it("should handle averaging functions", () => {
		const cols = ["Timestamp", "Temp"];
		const { evaluate, createContext } = compileFormula("avg3([Temp])", cols);
		const ctx = createContext?.();

		assert.equal(evaluate([10], ctx), 10);
		assert.equal(evaluate([20], ctx), 15);
		assert.equal(evaluate([30], ctx), 20);
		assert.equal(evaluate([40], ctx), 30);
	});

	it("should handle time-based averaging functions", () => {
		const cols = ["Timestamp", "Temp"];
		const { evaluate, createContext, usedColumnIndices } = compileFormula(
			"avg2s([Temp])",
			cols,
		);
		const ctx = createContext?.();

		assert.deepEqual(usedColumnIndices, [1, 0]);

		assert.equal(evaluate([10, 1000], ctx), 10);
		assert.equal(evaluate([20, 1001], ctx), 15);
		assert.equal(evaluate([30, 1002], ctx), 25);
		assert.equal(evaluate([40, 1003], ctx), 35);
	});

	it("should handle filter function", () => {
		const cols = ["Timestamp", "Temp"];
		const { evaluate, createContext } = compileFormula("filter([Temp])", cols);
		const ctx = createContext?.();

		const v1 = evaluate([10], ctx);
		assert.equal(v1, 10);
		const v2 = evaluate([20], ctx);
		assert.ok(v2 > 10);
		assert.ok(v2 < 20);
	});

	it("should handle basic arithmetic", () => {
		const { evaluate, usedColumnIndices } = compileFormula(
			"[Temp] + [Hum]",
			columns,
		);
		assert.deepEqual(usedColumnIndices, [1, 2]);
		assert.equal(evaluate([10, 20]), 30);
	});

	it("should handle trig and math functions", () => {
		const { evaluate: evalSin } = compileFormula("sin(pi/2)", columns);
		near(evalSin([]), 1);

		const { evaluate: evalSqrt } = compileFormula("sqrt(16)", columns);
		assert.equal(evalSqrt([]), 4);

		const { evaluate: evalAbs } = compileFormula("abs(-5)", columns);
		assert.equal(evalAbs([]), 5);
	});

	it("should handle multi-argument functions", () => {
		const { evaluate: evalMin } = compileFormula("min(10, 5, 20)", columns);
		assert.equal(evalMin([]), 5);

		const { evaluate: evalMax } = compileFormula("max(10, 5, 20)", columns);
		assert.equal(evalMax([]), 20);

		const { evaluate: evalAvg } = compileFormula("avg(10, 20, 30)", columns);
		assert.equal(evalAvg([]), 20);
	});

	it("should handle avg() over all numeric columns", () => {
		const { evaluate, usedColumnIndices } = compileFormula("avg()", columns);
		assert.deepEqual(usedColumnIndices, [1, 2, 3]);
		assert.equal(evaluate([10, 20, 30]), 20);
	});

	it("should handle avgDay resetting", () => {
		const { evaluate, createContext, usedColumnIndices } = compileFormula(
			"avgday([Temp])",
			columns,
		);
		const ctx = createContext?.();

		assert.deepEqual(usedColumnIndices, [1, 0]);

		const t1 = new Date("2023-01-01T10:00:00Z").getTime() / 1000;
		const t2 = new Date("2023-01-01T11:00:00Z").getTime() / 1000;
		const t3 = new Date("2023-01-02T10:00:00Z").getTime() / 1000;

		assert.equal(evaluate([10, t1], ctx), 10);
		assert.equal(evaluate([20, t2], ctx), 15);
		assert.equal(evaluate([40, t3], ctx), 40);
	});

	it("should handle constants pi and e", () => {
		const { evaluate } = compileFormula("pi * e", columns);
		near(evaluate([]), Math.PI * Math.E);
	});

	it("should handle log (base 10)", () => {
		const { evaluate } = compileFormula("log(100)", columns);
		assert.equal(evaluate([]), 2);
	});

	it("should handle power operator ^", () => {
		const { evaluate } = compileFormula("2^3", columns);
		assert.equal(evaluate([]), 8);
	});

	it("should handle nested expressions and brackets", () => {
		const { evaluate, usedColumnIndices } = compileFormula(
			"([Temp] + 10) * 2",
			columns,
		);
		assert.deepEqual(usedColumnIndices, [1]);
		assert.equal(evaluate([5]), 30);
	});

	it("should handle unary negation and negative numbers", () => {
		const { evaluate, usedColumnIndices } = compileFormula(
			"-[Temp] * -1",
			columns,
		);
		assert.deepEqual(usedColumnIndices, [1]);
		assert.equal(evaluate([10]), 10);

		const { evaluate: eval2 } = compileFormula("5 + -2", columns);
		assert.equal(eval2([]), 3);

		const { evaluate: eval3 } = compileFormula("-log(100)", columns);
		assert.equal(eval3([]), -2);
	});

	it("should return error for invalid columns", () => {
		const { error } = compileFormula("[NonExistent]", columns);
		assert.ok(error.includes("Column not found"));
	});

	it("should return error for invalid characters", () => {
		const { error } = compileFormula("window.alert(1)", columns);
		assert.notEqual(error, undefined);
	});

	it("should handle error paths for invalid tokens and compilation errors", () => {
		// Missing closing bracket
		const res1 = compileFormula("[Temp", columns);
		assert.ok(res1.error.includes("Missing closing bracket ]"));
		assert.equal(res1.evaluate([]), NaN);
		assert.deepEqual(res1.usedColumnIndices, []);

		// Unknown function
		const res2 = compileFormula("unknownfunc([Temp])", columns);
		assert.ok(res2.error.includes("Unknown function or constant: unknownfunc"));
		assert.equal(res2.evaluate([]), NaN);

		// Unexpected comma in expression without functions handling it
		const res3 = compileFormula("10, 20", columns);
		assert.ok(res3.error.includes("Unexpected comma"));
		assert.equal(res3.evaluate([]), NaN);

		// Mismatched parentheses - missing opening
		const res4 = compileFormula("10 + 20)", columns);
		assert.ok(res4.error.includes("Mismatched parentheses"));
		assert.equal(res4.evaluate([]), NaN);

		// Mismatched parentheses - missing closing
		const res5 = compileFormula("(10 + 20", columns);
		assert.ok(res5.error.includes("Mismatched parentheses"));
		assert.equal(res5.evaluate([]), NaN);

		// Mismatched parentheses - extra closing parenthesis
		const resExtraClose = compileFormula("1+1)", columns);
		assert.ok(resExtraClose.error.includes("Mismatched parentheses"));
		assert.equal(resExtraClose.evaluate([]), NaN);

		// Mismatched parentheses - missing closing on simple expression
		const resMissingClose = compileFormula("(1+1", columns);
		assert.ok(resMissingClose.error.includes("Mismatched parentheses"));
		assert.equal(resMissingClose.evaluate([]), NaN);

		// Mismatched parentheses - extra closing parenthesis on function
		const resExtraCloseFunc = compileFormula("min(1,2))", columns);
		assert.ok(resExtraCloseFunc.error.includes("Mismatched parentheses"));
		assert.equal(resExtraCloseFunc.evaluate([]), NaN);

		// Unexpected character during lexing
		const res6 = compileFormula("10 $ 20", columns);
		assert.ok(res6.error.includes("Unexpected character: $"));
		assert.equal(res6.evaluate([]), NaN);
		assert.deepEqual(res6.usedColumnIndices, []);

		const res7 = compileFormula("10 @ 20", columns);
		assert.ok(res7.error.includes("Unexpected character: @"));
		assert.equal(res7.evaluate([]), NaN);
		assert.deepEqual(res7.usedColumnIndices, []);
	});

	it("should handle missing functions coverage", () => {
		const resAsin = compileFormula("asin(1)", columns);
		near(resAsin.evaluate([]), Math.PI / 2);

		const resAcos = compileFormula("acos(1)", columns);
		near(resAcos.evaluate([]), 0);

		const resAtan = compileFormula("atan(1)", columns);
		near(resAtan.evaluate([]), Math.PI / 4);

		const resExp = compileFormula("exp(1)", columns);
		near(resExp.evaluate([]), Math.E);

		const resLn = compileFormula("ln(1)", columns);
		near(resLn.evaluate([]), 0);

		const resRound = compileFormula("round(1.5)", columns);
		assert.equal(resRound.evaluate([]), 2);

		const resFloor = compileFormula("floor(1.5)", columns);
		assert.equal(resFloor.evaluate([]), 1);

		const resCeil = compileFormula("ceil(1.5)", columns);
		assert.equal(resCeil.evaluate([]), 2);
	});

	it("should test sum() and sum() arguments coverage", () => {
		const { evaluate: evalSumAll } = compileFormula("sum()", columns);
		assert.equal(evalSumAll([10, 20, 30, 40]), 60);

		const { evaluate: evalSumArgs } = compileFormula("sum(10, 20)", columns);
		assert.equal(evalSumArgs([]), 30);
	});

	it("should test sumday, avghour, sumhour, avgminute, avgsecond", () => {
		const resSumDay = compileFormula("sumday([Temp])", columns);
		const ctxSumDay = resSumDay.createContext?.();
		const t1 = new Date("2023-01-01T10:00:00Z").getTime() / 1000;
		const t2 = new Date("2023-01-01T11:00:00Z").getTime() / 1000;
		const t3 = new Date("2023-01-02T10:00:00Z").getTime() / 1000;

		assert.equal(resSumDay.evaluate([10, t1], ctxSumDay), 10);
		assert.equal(resSumDay.evaluate([20, t2], ctxSumDay), 30);
		assert.equal(resSumDay.evaluate([40, t3], ctxSumDay), 40);

		const resAvgHour = compileFormula("avghour([Temp])", columns);
		const ctxAvgHour = resAvgHour.createContext?.();
		assert.equal(resAvgHour.evaluate([10, t1], ctxAvgHour), 10);
		assert.equal(resAvgHour.evaluate([20, t1 + 10], ctxAvgHour), 15);
		assert.equal(resAvgHour.evaluate([40, t2], ctxAvgHour), 40);

		const resSumHour = compileFormula("sumhour([Temp])", columns);
		const ctxSumHour = resSumHour.createContext?.();
		assert.equal(resSumHour.evaluate([10, t1], ctxSumHour), 10);
		assert.equal(resSumHour.evaluate([20, t1 + 10], ctxSumHour), 30);
		assert.equal(resSumHour.evaluate([40, t2], ctxSumHour), 40);

		const resAvgMin = compileFormula("avgminute([Temp])", columns);
		const ctxAvgMin = resAvgMin.createContext?.();
		assert.equal(resAvgMin.evaluate([10, t1], ctxAvgMin), 10);
		assert.equal(resAvgMin.evaluate([20, t1 + 10], ctxAvgMin), 15); // same minute
		assert.equal(resAvgMin.evaluate([40, t1 + 60], ctxAvgMin), 40); // next minute

		const resAvgSec = compileFormula("avgsecond([Temp])", columns);
		const ctxAvgSec = resAvgSec.createContext?.();
		assert.equal(resAvgSec.evaluate([10, t1], ctxAvgSec), 10);
		assert.equal(resAvgSec.evaluate([20, t1], ctxAvgSec), 15); // same second
		assert.equal(resAvgSec.evaluate([40, t1 + 1], ctxAvgSec), 40); // next second
	});

	it("should cover missing branches for evaluation logic", () => {
		// Testing the "Unexpected comma" error specifically where arguments are empty
		const resComma = compileFormula("1 , 2", columns);
		assert.equal(resComma.error, "Unexpected comma");

		// Testing "Unexpected comma" error when parsing comma within parentheses but outside of a function
		const resCommaParen = compileFormula("(1, 2)", columns);
		assert.equal(resCommaParen.error, "Unexpected comma");

		// Extra edge cases requested by reviewer
		const resMismatched1 = compileFormula("((1+2)", columns);
		assert.ok(resMismatched1.error.includes("Mismatched parentheses"));

		const resMismatched3 = compileFormula(")", columns);
		assert.ok(resMismatched3.error.includes("Mismatched parentheses"));

		const resMismatchedLeft = compileFormula("(1+1", columns);
		assert.ok(resMismatchedLeft.error.includes("Mismatched parentheses"));

		// Test for 'avg1' without unit
		const resAvg1 = compileFormula("avg1([Temp])", columns);
		const ctxAvg1 = resAvg1.createContext?.();
		assert.equal(resAvg1.evaluate([10], ctxAvg1), 10);
		assert.equal(resAvg1.evaluate([20], ctxAvg1), 20);

		// Test for 'avg1m' with minute unit
		const resAvg1m = compileFormula("avg1m([Temp])", columns);
		const ctxAvg1m = resAvg1m.createContext?.();
		assert.equal(resAvg1m.evaluate([10, 1000], ctxAvg1m), 10);

		// Test for 'avg1h' with hour unit
		const resAvg1h = compileFormula("avg1h([Temp])", columns);
		const ctxAvg1h = resAvg1h.createContext?.();
		assert.equal(resAvg1h.evaluate([10, 1000], ctxAvg1h), 10);

		// Test for 'avg1d' with day unit
		const resAvg1d = compileFormula("avg1d([Temp])", columns);
		const ctxAvg1d = resAvg1d.createContext?.();
		assert.equal(resAvg1d.evaluate([10, 1000], ctxAvg1d), 10);

		// Test evaluation without ctx for functions that expect one
		assert.equal(resAvg1d.evaluate([10, 1000]), 10);

		const resSumDay = compileFormula("sumday([Temp])", columns);
		assert.equal(resSumDay.evaluate([20, 1000]), 20);

		// Unknown column reference reports a clear error.
		const resUnknown = compileFormula("[Unknown]", columns);
		assert.ok(resUnknown.error.includes("Column not found: Unknown"));

		// Defensive fallback testing - providing unknown functions triggers an error
		// earlier in the lexer as checked in 'should return error for invalid characters'
		// but the token evaluation includes a fallback. This handles edge
		// cases we cannot easily trigger through the string compiler directly without mock modifications.
	});
});

describe("compileFormula — new language features", () => {
	const columns = ["Timestamp", "Temp", "Hum", "Press"];

	it("parses scientific-notation numeric literals", () => {
		assert.equal(compileFormula("1e3", columns).evaluate([]), 1000);
		near(compileFormula("1.5e-2", columns).evaluate([]), 0.015);
		assert.equal(compileFormula("2.5E+2 + 1", columns).evaluate([]), 251);
	});

	it("evaluates comparison and logical operators", () => {
		assert.equal(compileFormula("1 < 2", columns).evaluate([]), 1);
		assert.equal(compileFormula("1 > 2", columns).evaluate([]), 0);
		assert.equal(compileFormula("3 == 3", columns).evaluate([]), 1);
		assert.equal(compileFormula("3 != 3", columns).evaluate([]), 0);
		assert.equal(compileFormula("2 <= 2", columns).evaluate([]), 1);
		assert.equal(compileFormula("2 >= 3", columns).evaluate([]), 0);
		assert.equal(compileFormula("1 && 0", columns).evaluate([]), 0);
		assert.equal(compileFormula("1 || 0", columns).evaluate([]), 1);
		assert.equal(compileFormula("!0", columns).evaluate([]), 1);
		assert.equal(compileFormula("!5", columns).evaluate([]), 0);
	});

	it("comparison precedence works with arithmetic", () => {
		// 1 + 2 > 2 → 3 > 2 → 1
		assert.equal(compileFormula("1 + 2 > 2", columns).evaluate([]), 1);
		// && binds tighter than ||
		assert.equal(compileFormula("0 || 1 && 0", columns).evaluate([]), 0);
	});

	it("evaluates if(cond, a, b)", () => {
		const { evaluate, usedColumnIndices } = compileFormula(
			"if([Temp] > 100, 1, 0)",
			columns,
		);
		// Only [Temp] is referenced, so row is single-valued.
		assert.deepEqual(usedColumnIndices, [1]);
		assert.equal(evaluate([50]), 0);
		assert.equal(evaluate([150]), 1);
	});

	it("rejects if with wrong arity", () => {
		const { error } = compileFormula("if([Temp] > 0, 1)", columns);
		assert.ok(error.includes("if"));
		assert.ok(error.includes("3 argument"));
	});

	it("evaluates isnan and coalesce", () => {
		assert.equal(compileFormula("isnan(0/0)", columns).evaluate([]), 1);
		assert.equal(compileFormula("isnan(1)", columns).evaluate([]), 0);
		assert.equal(
			compileFormula("coalesce(0/0, 0/0, 7)", columns).evaluate([]),
			7,
		);
		assert.equal(compileFormula("coalesce(0/0, 0/0)", columns).evaluate([]), NaN);
	});

	it("evaluates new math functions", () => {
		assert.equal(compileFormula("mod(7, 3)", columns).evaluate([]), 1);
		assert.equal(compileFormula("mod(-7, 3)", columns).evaluate([]), 2);
		assert.equal(compileFormula("sign(-3)", columns).evaluate([]), -1);
		assert.equal(compileFormula("clamp(15, 0, 10)", columns).evaluate([]), 10);
		assert.equal(compileFormula("clamp(-5, 0, 10)", columns).evaluate([]), 0);
		near(compileFormula("atan2(1, 1)", columns).evaluate([]), Math.PI / 4);
		assert.equal(compileFormula("hypot(3, 4)", columns).evaluate([]), 5);
		assert.equal(compileFormula("log2(8)", columns).evaluate([]), 3);
		near(compileFormula("logn(3, 27)", columns).evaluate([]), 3);
		assert.equal(compileFormula("pow(2, 10)", columns).evaluate([]), 1024);
		assert.equal(compileFormula("trunc(3.7)", columns).evaluate([]), 3);
		assert.equal(compileFormula("trunc(-3.7)", columns).evaluate([]), -3);
		assert.equal(compileFormula("sinh(0)", columns).evaluate([]), 0);
		assert.equal(compileFormula("cosh(0)", columns).evaluate([]), 1);
		assert.equal(compileFormula("tanh(0)", columns).evaluate([]), 0);
	});

	it("evaluates median, std, var over arguments", () => {
		assert.equal(compileFormula("median(1, 2, 3)", columns).evaluate([]), 2);
		assert.equal(compileFormula("median(1, 2, 3, 4)", columns).evaluate([]), 2.5);
		// Sample (n-1) variance / std.
		near(
			compileFormula("var(2, 4, 4, 4, 5, 5, 7, 9)", columns).evaluate([]),
			32 / 7,
		);
		near(
			compileFormula("std(2, 4, 4, 4, 5, 5, 7, 9)", columns).evaluate([]),
			Math.sqrt(32 / 7),
		);
	});

	it("aggregates with no args fall back to all numeric row columns", () => {
		assert.equal(compileFormula("median()", columns).evaluate([10, 20, 30]), 20);
		assert.equal(compileFormula("std()", columns).usedColumnIndices.length, 3);
	});

	it("rolling(expr, n) is equivalent to legacy avgN", () => {
		const cols = ["Timestamp", "Temp"];
		const a = compileFormula("rolling([Temp], 3)", cols);
		const b = compileFormula("avg3([Temp])", cols);
		const ctxA = a.createContext?.();
		const ctxB = b.createContext?.();
		for (const v of [10, 20, 30, 40, 50]) {
			assert.equal(a.evaluate([v], ctxA), b.evaluate([v], ctxB));
		}
	});

	it("rollingMed/Std/Min/Max give correct running stats", () => {
		const cols = ["Timestamp", "Temp"];

		const med = compileFormula("rollingMed([Temp], 3)", cols);
		const cMed = med.createContext?.();
		assert.equal(med.evaluate([10], cMed), 10);
		assert.equal(med.evaluate([20], cMed), 15);
		assert.equal(med.evaluate([30], cMed), 20);
		assert.equal(med.evaluate([100], cMed), 30);

		const std = compileFormula("rollingStd([Temp], 3)", cols);
		const cStd = std.createContext?.();
		std.evaluate([2], cStd);
		std.evaluate([4], cStd);
		near(std.evaluate([6], cStd), 2);

		const rmin = compileFormula("rollingMin([Temp], 3)", cols);
		const cMin = rmin.createContext?.();
		rmin.evaluate([5], cMin);
		rmin.evaluate([3], cMin);
		assert.equal(rmin.evaluate([7], cMin), 3);

		const rmax = compileFormula("rollingMax([Temp], 3)", cols);
		const cMax = rmax.createContext?.();
		rmax.evaluate([5], cMax);
		rmax.evaluate([10], cMax);
		assert.equal(rmax.evaluate([7], cMax), 10);
	});

	it("rolling rejects non-constant window argument", () => {
		const { error } = compileFormula("rolling([Temp], [Hum])", columns);
		assert.ok(error.includes("constant number"));
	});

	it("rollingTime(expr, seconds) matches avgNs", () => {
		const cols = ["Timestamp", "Temp"];
		const a = compileFormula("rollingTime([Temp], 2)", cols);
		const b = compileFormula("avg2s([Temp])", cols);
		const ctxA = a.createContext?.();
		const ctxB = b.createContext?.();
		assert.equal(a.evaluate([10, 1000], ctxA), b.evaluate([10, 1000], ctxB));
		assert.equal(a.evaluate([20, 1001], ctxA), b.evaluate([20, 1001], ctxB));
		assert.equal(a.evaluate([30, 1002], ctxA), b.evaluate([30, 1002], ctxB));
	});

	it("lag(expr, n)", () => {
		const cols = ["Timestamp", "Temp"];
		const { evaluate, createContext } = compileFormula("lag([Temp], 2)", cols);
		const ctx = createContext?.();
		assert.equal(evaluate([10], ctx), NaN);
		assert.equal(evaluate([20], ctx), NaN);
		assert.equal(evaluate([30], ctx), 10);
		assert.equal(evaluate([40], ctx), 20);
	});

	it("diff(expr)", () => {
		const cols = ["Timestamp", "Temp"];
		const { evaluate, createContext } = compileFormula("diff([Temp])", cols);
		const ctx = createContext?.();
		assert.equal(evaluate([10], ctx), NaN);
		assert.equal(evaluate([13], ctx), 3);
		assert.equal(evaluate([20], ctx), 7);
		assert.equal(evaluate([19], ctx), -1);
	});

	it("cumsum / cumprod / cummax / cummin", () => {
		const cols = ["Timestamp", "Temp"];
		const sum = compileFormula("cumsum([Temp])", cols);
		const c1 = sum.createContext?.();
		assert.equal(sum.evaluate([1], c1), 1);
		assert.equal(sum.evaluate([2], c1), 3);
		assert.equal(sum.evaluate([3], c1), 6);

		const prod = compileFormula("cumprod([Temp])", cols);
		const c2 = prod.createContext?.();
		assert.equal(prod.evaluate([2], c2), 2);
		assert.equal(prod.evaluate([3], c2), 6);
		assert.equal(prod.evaluate([4], c2), 24);

		const mx = compileFormula("cummax([Temp])", cols);
		const c3 = mx.createContext?.();
		mx.evaluate([5], c3);
		mx.evaluate([3], c3);
		assert.equal(mx.evaluate([8], c3), 8);
		assert.equal(mx.evaluate([2], c3), 8);

		const mn = compileFormula("cummin([Temp])", cols);
		const c4 = mn.createContext?.();
		mn.evaluate([5], c4);
		mn.evaluate([3], c4);
		assert.equal(mn.evaluate([8], c4), 3);
		assert.equal(mn.evaluate([1], c4), 1);
	});

	it("filter(expr, processNoise) accepts tuning argument", () => {
		const cols = ["Timestamp", "Temp"];
		const slow = compileFormula("filter([Temp], 1e-6)", cols);
		const fast = compileFormula("filter([Temp], 0.5)", cols);
		const cS = slow.createContext?.();
		const cF = fast.createContext?.();
		slow.evaluate([0], cS);
		fast.evaluate([0], cF);
		const slowOut = slow.evaluate([100], cS);
		const fastOut = fast.evaluate([100], cF);
		// Fast filter should track the jump more aggressively.
		assert.ok(fastOut > slowOut);
	});

	it("error positions point at the offending character", () => {
		const r = compileFormula("1 + $ + 2", columns);
		assert.ok(r.error.includes("Unexpected character: $"));
		assert.equal(r.errorPos, 4);
	});

	it("modulo operator", () => {
		assert.equal(compileFormula("7 % 3", columns).evaluate([]), 1);
		assert.equal(compileFormula("-7 % 3", columns).evaluate([]), 2);
	});

	for (const [formula, error, pos] of [
		["[Temp] [Hum]", "Missing operator between values", 7],
		["2(3)", "Missing operator between values", 2],
		["5 %", 'Missing operand for "%"', 2],
		["* 2", 'Missing operand for "*"', 0],
		["-", 'Missing operand for "-"', 0],
		["sin 5", 'Expected "(" after function sin', 0],
		["()", "Empty formula", 0],
		["", "Empty formula", 0],
	])
		it(`rejects malformed ${formula}`, () => {
			const r = compileFormula(formula, columns);
			assert.equal(r.error, error);
			assert.equal(r.errorPos, pos);
		});

	it("still accepts well-formed nested and zero-arg calls", () => {
		for (const f of [
			"-(-[Temp])",
			"!([Temp] > 1) && 2",
			"max([Temp], [Hum]) - min([Hum], 3) ^ 2",
			"avg()",
			"rolling([Temp], 5) + avg5([Hum])",
			"if([Temp] > 1, [Hum], -1)",
		]) {
			assert.equal(compileFormula(f, columns).error, undefined, f);
		}
	});

	it("accepts every documented function example", () => {
		for (const fn of FUNCTIONS) {
			const cols = [
				"Time",
				...[...fn.example.matchAll(/\[([^\]]+)\]/g)].map((m) => m[1]),
			];
			if (fn.category === "regression") {
				const spec = matchRegressionFormula(fn.example);
				assert.equal(spec && !("error" in spec), true, fn.example);
			} else {
				// Some examples use placeholder names (e.g. `tau`); only the
				// structural checks must not trip on a documented example.
				assert.doesNotMatch(
					compileFormula(fn.example, cols).error ?? "",
					/Missing operand|Missing operator|Expected "\("|Empty formula|entire formula/,
					fn.example,
				);
			}
		}
	});

	it("rejects regression calls nested in a row-wise expression", () => {
		const r = compileFormula("2 * linreg([Temp])", columns);
		assert.ok(r.error.includes("must be the entire formula"));
		assert.equal(r.errorPos, 4);
	});
});

describe("evaluateFormulaSync", () => {
	it("should catch and return Error instances", () => {
		const params = {
			datasetId: "d1",
			name: "test",
			formula: "[A] + 1",
			columns: ["A"],
			rowCount: 1,
			columnData: [], // Missing data will cause TypeError when accessed
		};

		const result = evaluateFormulaSync(params);
		assert.equal(result.type, "error");
		if (result.type === "error") {
			assert.ok(result.error.includes("Cannot read properties of undefined"));
		}
	});
});

describe("evaluateFormulaSync — success paths", () => {
	// Build worker params the way graphStore does: columnData is ordered to
	// match compileFormula's usedColumnIndices. `fullColumns` is indexed by the
	// global column index.
	function buildParams(formula, columns, fullColumns) {
		const { usedColumnIndices } = compileFormula(formula, columns);
		const rowCount = fullColumns[0].length;
		const columnData = usedColumnIndices.map((idx) => ({
			data: Float32Array.from(fullColumns[idx]),
			refPoint: 0,
		}));
		return {
			datasetId: "d1",
			name: "calc",
			formula,
			columns,
			rowCount,
			columnData,
		};
	}

	function decode(col) {
		return Array.from(col.data, (v) => v + col.refPoint);
	}

	it("evaluates a plain arithmetic formula across all rows", () => {
		const params = buildParams(
			"[Temp] * 2",
			["Time", "Temp"],
			[
				[0, 1, 2, 3],
				[10, 20, 30, 40],
			],
		);
		const result = evaluateFormulaSync(params);
		assert.equal(result.type, "success");
		if (result.type === "success") {
			const decoded = decode(result.newColumn);
			[20, 40, 60, 80].forEach((v, i) => near(decoded[i], v, 3));
			assert.equal(result.sparseXColumn, undefined);
		}
	});

	it("returns an error for an invalid (non-compiling) formula", () => {
		const result = evaluateFormulaSync({
			datasetId: "d1",
			name: "calc",
			formula: "unknownfn([A])",
			columns: ["A"],
			rowCount: 1,
			columnData: [{ data: Float32Array.from([1]), refPoint: 0 }],
		});
		assert.equal(result.type, "error");
		if (result.type === "error") {
			assert.ok(result.error.includes("Unknown function"));
		}
	});

	it("evaluates a linear regression formula via the regression path", () => {
		// y = 2x + 1
		const result = evaluateFormulaSync({
			datasetId: "d1",
			name: "fit",
			formula: "linreg([Y])",
			columns: ["X", "Y"],
			rowCount: 5,
			columnData: [
				{ data: Float32Array.from([0, 1, 2, 3, 4]), refPoint: 0 },
				{ data: Float32Array.from([1, 3, 5, 7, 9]), refPoint: 0 },
			],
		});
		assert.equal(result.type, "success");
		if (result.type === "success") {
			const decoded = decode(result.newColumn);
			near(decoded[0], 1, 1);
			near(decoded[4], 9, 1);
		}
	});

	it("evaluates an avgDay group average into a sparse X/Y pair", () => {
		const day1 = Date.UTC(2020, 0, 1, 12, 0, 0); // ms (> 1e11 ⇒ used as-is)
		const day2 = Date.UTC(2020, 0, 2, 12, 0, 0);
		const params = buildParams(
			"avgDay([Value])",
			["Time", "Value"],
			[
				[day1, day1 + 3.6e6, day2, day2 + 3.6e6],
				[10, 20, 100, 200],
			],
		);
		const result = evaluateFormulaSync(params);
		assert.equal(result.type, "success");
		if (result.type === "success") {
			assert.equal(result.newColumn.data.length, 2);
			const decoded = decode(result.newColumn);
			[15, 150].forEach((v, i) => near(decoded[i], v, 2));
			assert.notEqual(result.sparseXColumn, undefined);
			assert.equal(result.sparseXColumn?.data.length, 2);
		}
	});

	it("returns an error when the group-average column is missing", () => {
		const result = evaluateFormulaSync({
			datasetId: "d1",
			name: "calc",
			formula: "avgDay([Missing])",
			columns: ["Time", "Value"],
			rowCount: 1,
			columnData: [{ data: Float32Array.from([0]), refPoint: 0 }],
		});
		assert.equal(result.type, "error");
	});

	it("applies center alignment for legacy rolling averages (avgNc)", () => {
		const params = buildParams(
			"avg3c([Temp])",
			["Time", "Temp"],
			[
				[0, 1, 2, 3, 4],
				[0, 10, 20, 30, 40],
			],
		);
		const result = evaluateFormulaSync(params);
		assert.equal(result.type, "success");
		if (result.type === "success") {
			// Unaligned avg3 = [0,5,10,20,30]; center shift of 1 pulls each value
			// one row earlier, clamping the tail.
			const decoded = decode(result.newColumn);
			[5, 10, 20, 30, 30].forEach((v, i) => near(decoded[i], v, 2));
		}
	});

	it("applies right alignment for legacy rolling averages (avgNr)", () => {
		const params = buildParams(
			"avg3r([Temp])",
			["Time", "Temp"],
			[
				[0, 1, 2, 3, 4],
				[0, 10, 20, 30, 40],
			],
		);
		const result = evaluateFormulaSync(params);
		assert.equal(result.type, "success");
		if (result.type === "success") {
			// Right shift of 2 over avg3 = [0,5,10,20,30] ⇒ [10,20,30,30,30].
			const decoded = decode(result.newColumn);
			[10, 20, 30, 30, 30].forEach((v, i) => near(decoded[i], v, 2));
		}
	});

	it("handles the new-form rolling(...) literal-argument alignment", () => {
		const params = buildParams(
			"rollingC([Temp], 3)",
			["Time", "Temp"],
			[
				[0, 1, 2, 3, 4],
				[0, 10, 20, 30, 40],
			],
		);
		const result = evaluateFormulaSync(params);
		assert.equal(result.type, "success");
		if (result.type === "success") {
			const decoded = decode(result.newColumn);
			assert.equal(decoded.length, 5);
			decoded.forEach((v) => assert.equal(Number.isFinite(v), true));
		}
	});

	it("handles the new-form rollingTime(...) alignment with a time window", () => {
		const params = buildParams(
			"rollingTimeC([Temp], 2)",
			["Time", "Temp"],
			[
				[1000, 1001, 1002, 1003, 1004],
				[0, 10, 20, 30, 40],
			],
		);
		const result = evaluateFormulaSync(params);
		assert.equal(result.type, "success");
		if (result.type === "success") {
			assert.equal(decode(result.newColumn).length, 5);
		}
	});
});

describe("compileFormula generic error fallback", () => {
	it("returns a generic error message for non-FormulaError exceptions (TypeError)", () => {
		// Passing an invalid argument to trigger a native TypeError inside compileFormula
		const result = compileFormula(undefined, ["Col1"]);
		assert.notEqual(result.error, undefined);
		assert.ok(result.error.includes("Cannot read properties of undefined"));
		assert.equal(result.evaluate([]), NaN);
	});

	it("returns a stringified error message for non-Error exceptions", () => {
		// Passing an object with a getter that throws a string primitive
		// when accessed during iteration over availableColumns.
		const evilColumns = {
			get length() {
				throw "Mock string error";
			},
		};

		const result = compileFormula("[Col1]", evilColumns);
		assert.equal(result.error, "Mock string error");
		assert.equal(result.evaluate([]), NaN);
	});
});

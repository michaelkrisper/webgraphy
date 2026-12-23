import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { near } from "../../../__tests__/assertions.js";

import {
	isTruthy,
	MATH_UNARY,
	mathModulo,
	median,
	sampleVariance,
} from "../math.js";

describe("MATH_UNARY", () => {
	it("maps log to base 10 and ln to the natural log", () => {
		near(MATH_UNARY.log(1000), 3);
		near(MATH_UNARY.ln(Math.E), 1);
		assert.equal(MATH_UNARY.log2(8), 3);
	});

	it("isnan returns 1/0 instead of a boolean", () => {
		assert.equal(MATH_UNARY.isnan(NaN), 1);
		assert.equal(MATH_UNARY.isnan(0), 0);
		assert.equal(MATH_UNARY.isnan(Infinity), 0);
	});

	it("rounding helpers follow Math semantics", () => {
		assert.equal(MATH_UNARY.round(-1.5), -1);
		assert.equal(MATH_UNARY.floor(-1.5), -2);
		assert.equal(MATH_UNARY.ceil(-1.5), -1);
		assert.equal(MATH_UNARY.trunc(-1.5), -1);
		assert.equal(MATH_UNARY.sign(-3), -1);
	});
});

describe("mathModulo", () => {
	it("returns a result with the sign of the divisor (floored modulo)", () => {
		assert.equal(mathModulo(7, 3), 1);
		assert.equal(mathModulo(-7, 3), 2);
		assert.equal(mathModulo(7, -3), -2);
		near(mathModulo(5.5, 2), 1.5);
	});

	it("is NaN for a zero divisor", () => {
		assert.equal(mathModulo(1, 0), NaN);
	});
});

describe("isTruthy", () => {
	it("treats 0 and NaN as false, everything else as true", () => {
		assert.equal(isTruthy(0), false);
		assert.equal(isTruthy(-0), false);
		assert.equal(isTruthy(NaN), false);
		assert.equal(isTruthy(1), true);
		assert.equal(isTruthy(-0.001), true);
		assert.equal(isTruthy(Infinity), true);
	});
});

describe("sampleVariance", () => {
	it("uses the n-1 denominator", () => {
		near(sampleVariance([2, 4, 4, 4, 5, 5, 7, 9]), 32 / 7);
	});

	it("is 0 for fewer than two values", () => {
		assert.equal(sampleVariance([]), 0);
		assert.equal(sampleVariance([42]), 0);
	});
});

describe("median", () => {
	it("picks the middle of an odd-length list regardless of order", () => {
		assert.equal(median([9, 1, 5]), 5);
	});

	it("averages the two middle values of an even-length list", () => {
		assert.equal(median([4, 1, 3, 2]), 2.5);
	});

	it("sorts numerically, not lexicographically", () => {
		assert.equal(median([10, 9, 100]), 10);
	});

	it("does not mutate its input", () => {
		const v = [3, 1, 2];
		median(v);
		assert.deepEqual(v, [3, 1, 2]);
	});

	it("is NaN for an empty list", () => {
		assert.equal(median([]), NaN);
	});
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { near } from "../../__tests__/assertions.js";

import {
	AXIS_EPSILON,
	calcNumericPrecision,
	calcNumericStep,
	calcNumericTicks,
	formatAxisLabel,
	formatLogTickLabel,
} from "../axisCalculations.js";
import { getAxisById } from "../axisId.js";
import { setDisplayLocale } from "../displayFormat.js";

describe("Constants", () => {
	it("exports AXIS_EPSILON correctly", () => {
		assert.equal(AXIS_EPSILON, 1e-10);
	});
});

describe("calcNumericStep", () => {
	it("rounds to nice steps", () => {
		assert.equal(calcNumericStep(10, 5), 2);
		assert.equal(calcNumericStep(100, 5), 20);
		assert.equal(calcNumericStep(0.3, 3), 0.1);
	});

	it("returns 1 for zero or negative range", () => {
		assert.equal(calcNumericStep(0, 5), 1);
		assert.equal(calcNumericStep(-10, 5), 1);
	});

	it("handles maxTicks less than 1 by clamping to 1", () => {
		// raw = 10 / Math.max(1, 0) = 10. mag = 10, norm = 1. Output: 1 * 10 = 10
		assert.equal(calcNumericStep(10, 0), 10);
		// raw = 10 / Math.max(1, -5) = 10. mag = 10, norm = 1. Output: 1 * 10 = 10
		assert.equal(calcNumericStep(10, -5), 10);
		assert.equal(calcNumericStep(10, 0.5), 10);
	});

	it("calculates norm < 1.5 -> step 1", () => {
		// raw = 1.2, mag = 1, norm = 1.2
		assert.equal(calcNumericStep(1.2 * 10, 10), 1);
		// raw = 14, mag = 10, norm = 1.4 -> 1 * 10
		assert.equal(calcNumericStep(14, 1), 10);
	});

	it("calculates norm < 3 -> step 2", () => {
		// raw = 2, mag = 1, norm = 2 -> 2 * 1
		assert.equal(calcNumericStep(2 * 10, 10), 2);
		// raw = 28, mag = 10, norm = 2.8 -> 2 * 10
		assert.equal(calcNumericStep(28, 1), 20);
	});

	it("calculates norm < 7 -> step 5", () => {
		// raw = 5, mag = 1, norm = 5 -> 5 * 1
		assert.equal(calcNumericStep(5 * 10, 10), 5);
		// raw = 68, mag = 10, norm = 6.8 -> 5 * 10
		assert.equal(calcNumericStep(68, 1), 50);
	});

	it("calculates norm >= 7 -> step 10", () => {
		// raw = 8, mag = 1, norm = 8 -> 10 * 1
		assert.equal(calcNumericStep(8 * 10, 10), 10);
		// raw = 95, mag = 10, norm = 9.5 -> 10 * 10
		assert.equal(calcNumericStep(95, 1), 100);
	});

	it("handles very small positive raw values", () => {
		// range = 1e-10, maxTicks = 2 -> raw = 5e-11
		// mag = 1e-11, norm = 5 -> 5 * 1e-11 = 5e-11
		near(calcNumericStep(1e-10, 2), 5e-11);
	});
});

describe("calcNumericPrecision", () => {
	it("returns 0 for integer steps", () => {
		assert.equal(calcNumericPrecision(1), 0);
		assert.equal(calcNumericPrecision(2), 0);
		assert.equal(calcNumericPrecision(10), 0);
		assert.equal(calcNumericPrecision(100), 0);
	});

	it("returns correct precision for fractional steps", () => {
		assert.equal(calcNumericPrecision(0.5), 1);
		assert.equal(calcNumericPrecision(0.1), 1);
		assert.equal(calcNumericPrecision(0.05), 2);
		assert.equal(calcNumericPrecision(0.01), 2);
		assert.equal(calcNumericPrecision(0.001), 3);
	});

	it("caps precision at 20 for very small steps", () => {
		assert.equal(calcNumericPrecision(1e-25), 20);
		assert.equal(calcNumericPrecision(1e-30), 20);
	});

	it("handles 0 by returning 0 (defaults to 1)", () => {
		assert.equal(calcNumericPrecision(0), 0);
	});
});

describe("formatAxisLabel", () => {
	it("returns '0' for values close to zero", () => {
		assert.equal(formatAxisLabel(0, 2), "0");
		assert.equal(formatAxisLabel(1e-13, 2), "0");
		assert.equal(formatAxisLabel(-1e-13, 2), "0");
	});

	it("formats normal numbers according to precision", () => {
		assert.equal(formatAxisLabel(1.2345, 2), "1.23");
		assert.equal(formatAxisLabel(100, 0), "100");
		assert.equal(formatAxisLabel(100.5, 1), "100.5");
	});

	it("uses exponential notation for strings longer than 12 characters", () => {
		assert.equal(formatAxisLabel(1234567890123, 0), "1e+12");
		assert.equal(formatAxisLabel(0.000000000001, 12), "1.0000e-12");
	});

	it("caps exponential precision at 4 decimal places or given precision", () => {
		assert.equal(formatAxisLabel(1234567890123, 2), "1.23e+12");
		assert.equal(formatAxisLabel(1234567890123, 5), "1.2346e+12");
	});

	it("uses the display locale's decimal separator, ungrouped", () => {
		// The axis must read like the tooltip: 1,5 for a German user.
		setDisplayLocale("de-DE");
		try {
			assert.equal(formatAxisLabel(1.5, 1), "1,5");
			assert.equal(formatAxisLabel(12345.25, 2), "12345,25");
			assert.equal(formatAxisLabel(-0.25, 2), "-0,25");
			assert.equal(formatAxisLabel(1234567890123, 2), "1,23e+12");
			assert.equal(formatLogTickLabel(0.002), "0,002");
			assert.equal(formatLogTickLabel(2.5e-5), "2,5×10⁻⁵");
		} finally {
			setDisplayLocale("en-US");
		}
	});
});

describe("calcNumericTicks", () => {
	it("are the multiples within the range, both ends included", () => {
		assert.deepEqual(calcNumericTicks(-3, 4, 2), [-2, 0, 2, 4]);
		assert.deepEqual(calcNumericTicks(0.1, 0.3, 0.1), [0.1, 0.2, 0.3]);
		for (const step of [0.05, 0.1, 0.2, 1e-7, 5e-12]) {
			const ticks = calcNumericTicks(0, Number((20 * step).toPrecision(3)), step);
			assert.equal(ticks.length, 21);
		}
	});
	it("end somewhere, whatever the step", () => {
		assert.equal(calcNumericTicks(0, 1e6, 1).length, 201);
		assert.ok(calcNumericTicks(1e20, 1e20 + 1e5, 1).length <= 201);
	});
});

describe("getAxisById", () => {
	it("returns axis via direct lookup for canonical IDs", () => {
		const axes = [{ id: "axis-1" }, { id: "axis-2" }, { id: "axis-3" }];
		assert.equal(getAxisById(axes, "axis-2"), axes[1]);
	});

	it("falls back to .find() for out-of-order arrays", () => {
		const axes = [{ id: "axis-3" }, { id: "axis-1" }, { id: "axis-2" }];
		assert.equal(getAxisById(axes, "axis-1"), axes[1]);
	});

	it("falls back to .find() for non-canonical IDs", () => {
		const axes = [{ id: "custom-id-1" }, { id: "custom-id-2" }];
		assert.equal(getAxisById(axes, "custom-id-2"), axes[1]);
	});

	it("returns undefined when the ID does not exist in the array", () => {
		const axes = [{ id: "axis-1" }, { id: "axis-2" }];
		assert.equal(getAxisById(axes, "axis-3"), undefined);
		assert.equal(getAxisById(axes, "custom-id"), undefined);
	});

	it("returns undefined when the array is empty", () => {
		assert.equal(getAxisById([], "axis-1"), undefined);
	});

	it("handles malformed canonical IDs by falling back to find", () => {
		const axes = [{ id: "axis-abc" }];
		assert.equal(getAxisById(axes, "axis-abc"), axes[0]);
	});
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { near as closeTo } from "../../__tests__/assertions.js";
import { fitRange } from "../autoScale.js";
import { approach, cropRange, panRange, zoomRange } from "../ranges.js";

const near = (actual, min, max) => {
	closeTo(actual.min, min, 9);
	closeTo(actual.max, max, 9);
};

describe("on a linear axis", () => {
	it("crops, pans and zooms", () => {
		near(cropRange({ min: 0, max: 10 }, 0.2, 0.5, false), 2, 5);
		near(panRange({ min: 0, max: 10 }, -0.1, false), -1, 9);
		// The value a quarter along the axis stays where it is.
		near(zoomRange({ min: 0, max: 8 }, 0.25, 0.5, false), 1, 5);
	});
});

describe("on a log axis", () => {
	it("crops, pans and zooms by decades", () => {
		const range = { min: 1, max: 10_000 };
		near(cropRange(range, 0.25, 0.5, true), 10, 100);
		near(panRange({ min: 1, max: 100 }, 0.5, true), 10, 1000);
		near(zoomRange(range, 0.5, 0.5, true), 10, 1000);
	});
});

describe("approach", () => {
	const from = { min: 0, max: 10 };
	const to = { min: 10, max: 20 };

	it("covers a share of the way", () => {
		near(approach(from, to, 0.5, false), 5, 15);
	});

	it("covers the way in decades on a log axis", () => {
		near(
			approach({ min: 1, max: 10 }, { min: 100, max: 1000 }, 0.5, true),
			10,
			100,
		);
	});

	it("arrives at the target itself", () => {
		assert.equal(approach(from, to, 1, false), to);
		let range = from;
		let steps = 0;
		while (range !== to && steps < 100) {
			range = approach(range, to, 0.35, false);
			steps++;
		}
		assert.equal(range, to);
		assert.ok(steps < 30);
	});
});

describe("fitRange", () => {
	it("leaves room around the data, also around a single value", () => {
		near(fitRange({ min: 0, max: 100 }, false), -5, 105);
		const { min, max } = fitRange({ min: 3, max: 3 }, false);
		assert.ok(min < 3);
		assert.ok(max > 3);
	});

	it("puts the data into one slice, the first one on top", () => {
		// 110 high with its padding, so two slices are 220.
		near(fitRange({ min: 0, max: 100 }, false, 0, 2), -115, 105);
		near(fitRange({ min: 0, max: 100 }, false, 1, 2), -5, 215);
	});

	it("stays positive on a log axis", () => {
		assert.ok(fitRange({ min: 1, max: 1000 }, true, 0, 3).min > 0);
	});
});

import { describe, expect, it } from "vitest";
import { fitRange } from "../autoScale";
import { approach, cropRange, panRange, zoomRange } from "../ranges";

const near = (min: number, max: number) => ({
	min: expect.closeTo(min, 9),
	max: expect.closeTo(max, 9),
});

describe("on a linear axis", () => {
	it("crops, pans and zooms", () => {
		expect(cropRange({ min: 0, max: 10 }, 0.2, 0.5, false)).toEqual(near(2, 5));
		expect(panRange({ min: 0, max: 10 }, -0.1, false)).toEqual(near(-1, 9));
		// The value a quarter along the axis stays where it is.
		expect(zoomRange({ min: 0, max: 8 }, 0.25, 0.5, false)).toEqual(near(1, 5));
	});
});

describe("on a log axis", () => {
	it("crops, pans and zooms by decades", () => {
		const range = { min: 1, max: 10_000 };
		expect(cropRange(range, 0.25, 0.5, true)).toEqual(near(10, 100));
		expect(panRange({ min: 1, max: 100 }, 0.5, true)).toEqual(near(10, 1000));
		expect(zoomRange(range, 0.5, 0.5, true)).toEqual(near(10, 1000));
	});
});

describe("approach", () => {
	const from = { min: 0, max: 10 };
	const to = { min: 10, max: 20 };

	it("covers a share of the way", () => {
		expect(approach(from, to, 0.5, false)).toEqual(near(5, 15));
	});

	it("covers the way in decades on a log axis", () => {
		expect(
			approach({ min: 1, max: 10 }, { min: 100, max: 1000 }, 0.5, true),
		).toEqual(near(10, 100));
	});

	it("arrives at the target itself", () => {
		expect(approach(from, to, 1, false)).toBe(to);
		let range = from;
		let steps = 0;
		while (range !== to && steps < 100) {
			range = approach(range, to, 0.35, false);
			steps++;
		}
		expect(range).toBe(to);
		expect(steps).toBeLessThan(30);
	});
});

describe("fitRange", () => {
	it("leaves room around the data, also around a single value", () => {
		expect(fitRange({ min: 0, max: 100 }, false)).toEqual(near(-5, 105));
		const { min, max } = fitRange({ min: 3, max: 3 }, false);
		expect(min).toBeLessThan(3);
		expect(max).toBeGreaterThan(3);
	});

	it("puts the data into one slice, the first one on top", () => {
		// 110 high with its padding, so two slices are 220.
		expect(fitRange({ min: 0, max: 100 }, false, 0, 2)).toEqual(near(-115, 105));
		expect(fitRange({ min: 0, max: 100 }, false, 1, 2)).toEqual(near(-5, 215));
	});

	it("stays positive on a log axis", () => {
		expect(fitRange({ min: 1, max: 1000 }, true, 0, 3).min).toBeGreaterThan(0);
	});
});

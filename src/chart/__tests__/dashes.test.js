import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { near } from "../../__tests__/assertions.js";
import { DASH_FLOATS, dashSegments } from "../dashes.js";

const f = (...values) => new Float32Array(values);
const linear = { xLog: false, yLog: false, xScale: 2, yScale: -1 };
/** The distances at which the segments start. */
const starts = (segments) =>
	[...segments].filter((_, i) => i % DASH_FLOATS === 4);

describe("dashSegments", () => {
	it("holds both ends of each segment and the distance so far", () => {
		const line = { x: f(0, 3, 6), y: f(0, 8, 8), runs: [0, 3] };
		assert.deepEqual(
			[...dashSegments(line, 0, 0, linear)],
			[0, 0, 3, 8, 0, 3, 8, 6, 8, 10],
		);
	});

	it("starts anew in every run and needs two samples", () => {
		const x = f(0, 5, 10, 15, 20, 25, 30);
		const line = { x, y: x.map(() => 1), runs: [0, 3, 3, 1, 4, 3] };
		assert.deepEqual(starts(dashSegments(line, 0, 0, linear)), [0, 10, 0, 10]);
	});

	it("measures in decades on a log axis", () => {
		const scale = { xLog: true, yLog: false, xScale: 50, yScale: 1 };
		const line = { x: f(0, 90, 990), y: f(0, 0, 0), runs: [0, 3] };
		const [first, second] = starts(dashSegments(line, 10, 0, scale));
		near(first, 0);
		near(second, 50);
	});

	it("starts anew behind a value without a logarithm", () => {
		const scale = { xLog: false, yLog: true, xScale: 1, yScale: 1 };
		const line = { x: f(0, 1, 2, 3, 4), y: f(1, 1, -1, 1, 1), runs: [0, 5] };
		assert.deepEqual(starts(dashSegments(line, 0, 0, scale)), [0, 1, 0, 0]);
	});
});

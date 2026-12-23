import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { processRawColumn } from "../data-processing.js";

describe("processRawColumn", () => {
	it("should process basic array correctly", () => {
		const data = [10, 20, 5, 15];
		const result = processRawColumn(data);

		assert.equal(result.refPoint, 10);
		assert.deepEqual(result.bounds, { min: 5, max: 20 });

		// Relative to refPoint (10)
		assert.deepEqual(Array.from(result.data), [0, 10, -5, 5]);
	});

	it("should handle NaNs and nulls at the beginning", () => {
		// We cast null to any here just to test runtime resilience if malicious/bad data gets passed
		// @ts-expect-error - Expected to test bad data resilience
		const data = [NaN, null, 10, 20];
		const result = processRawColumn(data);

		assert.equal(result.refPoint, 10);
		assert.deepEqual(result.bounds, { min: 10, max: 20 });

		assert.equal(Number.isNaN(result.data[0]), true);
		assert.equal(Number.isNaN(result.data[1]), true);
		assert.equal(result.data[2], 0);
		assert.equal(result.data[3], 10);
	});

	it("should handle NaNs in the middle", () => {
		const data = [10, NaN, 20];
		const result = processRawColumn(data);

		assert.equal(result.refPoint, 10);
		assert.deepEqual(result.bounds, { min: 10, max: 20 });

		assert.equal(result.data[0], 0);
		assert.equal(Number.isNaN(result.data[1]), true);
		assert.equal(result.data[2], 10);
	});

	it("should calculate bounds correctly for large arrays", () => {
		const rowCount = 1000;
		const data = new Float64Array(rowCount);

		for (let i = 0; i < rowCount; i++) {
			if (i < 500) {
				data[i] = i + 10; // 10 to 509
			} else {
				data[i] = i - 1000; // -500 to -1
			}
		}

		const result = processRawColumn(data);

		assert.equal(result.refPoint, 10);
		assert.deepEqual(result.bounds, { min: -500, max: 509 });
	});

	it("should handle an array of all NaNs/nulls", () => {
		// @ts-expect-error - Expected to test bad data resilience
		const data = [NaN, null, NaN];
		const result = processRawColumn(data);

		assert.equal(result.refPoint, 0);
		assert.deepEqual(result.bounds, { min: Infinity, max: -Infinity });

		assert.equal(Number.isNaN(result.data[0]), true);
		assert.equal(Number.isNaN(result.data[1]), true);
		assert.equal(Number.isNaN(result.data[2]), true);
	});

	it("should handle an empty array", () => {
		const data = [];
		const result = processRawColumn(data);

		assert.equal(result.refPoint, 0);
		assert.deepEqual(result.bounds, { min: Infinity, max: -Infinity });
		assert.equal(result.data.length, 0);
	});

	it("should handle arrays with strings that cannot be parsed as numbers", () => {
		// @ts-expect-error - Expected to test bad data resilience
		const data = [10, "foo", 20];
		const result = processRawColumn(data);

		assert.equal(result.refPoint, 10);
		assert.deepEqual(result.bounds, { min: 10, max: 20 });

		assert.equal(result.data[0], 0);
		assert.equal(Number.isNaN(result.data[1]), true);
		assert.equal(result.data[2], 10);
	});

	it("should handle arrays with strings at the beginning", () => {
		// @ts-expect-error - Expected to test bad data resilience
		const data = ["foo", 20];
		const result = processRawColumn(data);

		assert.equal(result.refPoint, 20);
		assert.deepEqual(result.bounds, { min: 20, max: 20 });
		assert.equal(Number.isNaN(result.data[0]), true);
		assert.equal(result.data[1], 0);
	});
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { near } from "../../../__tests__/assertions.js";

import { columnStatistics } from "../stats.js";

const col = (values, refPoint = 0) => ({
	data: new Float32Array(values),
	refPoint,
});

describe("columnStatistics", () => {
	it("skips non-finite values", () => {
		const st = columnStatistics(col([1, Number.NaN, 3, Infinity, 5]));
		assert.deepEqual(st, { rows: 5, n: 3, min: 1, max: 5, mean: 3, std: 2 });
	});

	it("keeps precision under a large refPoint", () => {
		const ref = 1_700_000_000;
		const st = columnStatistics(col([0.25, 0.5, 0.75], ref));
		assert.equal(st.mean, ref + 0.5);
		assert.equal(st.min, ref + 0.25);
		near(st.std, 0.25, 12);
	});

	it("filters by an unsorted x column, offset by its refPoint", () => {
		const x = col([3, 1, 2, 0, Number.NaN], 100);
		const y = col([30, 10, 20, 0, 99]);
		assert.partialDeepStrictEqual(
			columnStatistics(y, x, { min: 101, max: 102 }),
			{
				rows: 2,
				n: 2,
				min: 10,
				max: 20,
			},
		);
	});

	it("reports an empty selection", () => {
		const st = columnStatistics(col([1, 2]), col([0, 1]), { min: 5, max: 6 });
		assert.equal(st.rows, 0);
		assert.equal(st.n, 0);
		assert.equal(st.mean, NaN);
		assert.equal(st.std, null);
		assert.equal(columnStatistics(col([4])).std, null);
	});
});

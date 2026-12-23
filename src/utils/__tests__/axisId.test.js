import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { DEFAULT_X_AXIS_ID, getAxisById } from "../axisId.js";

const slots = (n) =>
	Array.from({ length: n }, (_, i) => ({ id: `axis-${i + 1}`, n: i }));

describe("getAxisById", () => {
	it("maps canonical ids straight to their slot", () => {
		const axes = slots(9);
		assert.equal(getAxisById(axes, "axis-1"), axes[0]);
		assert.equal(getAxisById(axes, "axis-9"), axes[8]);
		assert.equal(getAxisById(axes, DEFAULT_X_AXIS_ID), axes[0]);
	});

	it("falls back to a scan when the array is out of order", () => {
		const axes = slots(3).reverse();
		assert.equal(getAxisById(axes, "axis-1")?.n, 0);
		assert.equal(getAxisById(axes, "axis-3")?.n, 2);
	});

	it("finds non-canonical ids and returns undefined for unknown ones", () => {
		const axes = [{ id: "custom" }, { id: "axis-2" }];
		assert.equal(getAxisById(axes, "custom"), axes[0]);
		assert.equal(getAxisById(axes, "axis-2"), axes[1]);
		assert.equal(getAxisById(axes, "axis-0"), undefined);
		assert.equal(getAxisById(axes, "axis-10"), undefined);
		assert.equal(getAxisById(axes, ""), undefined);
		assert.equal(getAxisById([], "axis-1"), undefined);
	});
});

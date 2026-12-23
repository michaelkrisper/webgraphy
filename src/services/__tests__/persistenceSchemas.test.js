import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ConfigSchema } from "../persistenceSchemas.js";

const config = (extra = {}) => ({
	series: [
		{
			id: "s1",
			sourceId: "ds1",
			name: "Temp",
			yColumn: "Temp",
			yAxisId: "axis-1",
			pointStyle: "none",
			pointColor: "#123456",
			lineStyle: "solid",
			lineColor: "#123456",
			...extra,
		},
	],
	legendVisible: true,
	crosshairVisible: true,
});

const widthOf = (raw) => {
	const parsed = ConfigSchema.safeParse(raw);
	assert.equal(parsed.success, true);
	return parsed.data?.series[0].lineWidth;
};

describe("SeriesConfigSchema lineWidth", () => {
	it("is optional: configs saved before widths existed load unchanged", () => {
		assert.equal(widthOf(config()), undefined);
	});

	for (const w of [0.5, 1.5, 4, 10])
		it(`keeps ${w} px`, () => {
			assert.equal(widthOf(config({ lineWidth: w })), w);
		});

	for (const w of [0.25, 10.5, Number.POSITIVE_INFINITY, Number.NaN, "2", null])
		it(`drops ${w} instead of rejecting the whole config`, () => {
			assert.equal(widthOf(config({ lineWidth: w })), undefined);
		});
});

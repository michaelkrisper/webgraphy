import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { dateKey, granularityOf, toMillis } from "../date.js";

describe("toMillis", () => {
	const ms = Date.UTC(2024, 5, 15, 12, 30, 45);

	it("scales seconds up", () => {
		assert.equal(toMillis(ms / 1000), ms);
	});

	it("passes milliseconds through", () => {
		assert.equal(toMillis(ms), ms);
	});

	it("scales microseconds down", () => {
		assert.equal(toMillis(ms * 1000), ms);
	});
});

describe("dateKey", () => {
	const a = new Date(2024, 0, 2, 3, 4, 5);
	const sameMinute = new Date(2024, 0, 2, 3, 4, 59);
	const sameHour = new Date(2024, 0, 2, 3, 59, 0);
	const sameDay = new Date(2024, 0, 2, 23, 0, 0);

	it("groups by day", () => {
		assert.equal(dateKey(a, "day"), dateKey(sameDay, "day"));
		assert.notEqual(dateKey(a, "day"), dateKey(new Date(2024, 0, 3), "day"));
	});

	it("groups by hour", () => {
		assert.equal(dateKey(a, "hour"), dateKey(sameHour, "hour"));
		assert.notEqual(dateKey(a, "hour"), dateKey(sameDay, "hour"));
	});

	it("groups by minute", () => {
		assert.equal(dateKey(a, "minute"), dateKey(sameMinute, "minute"));
		assert.notEqual(dateKey(a, "minute"), dateKey(sameHour, "minute"));
	});

	it("groups by second", () => {
		assert.equal(
			dateKey(a, "second"),
			dateKey(new Date(2024, 0, 2, 3, 4, 5, 999), "second"),
		);
		assert.notEqual(dateKey(a, "second"), dateKey(sameMinute, "second"));
	});

	it("does not collide across months with the same day number", () => {
		assert.notEqual(
			dateKey(new Date(2024, 0, 12), "day"),
			dateKey(new Date(2024, 1, 2), "day"),
		);
	});
});

describe("granularityOf", () => {
	it("derives the granularity from the function-name suffix", () => {
		assert.equal(granularityOf("time_avg_day"), "day");
		assert.equal(granularityOf("time_avg_hour"), "hour");
		assert.equal(granularityOf("time_sum_minute"), "minute");
		assert.equal(granularityOf("time_avg_second"), "second");
		assert.equal(granularityOf("anything_else"), "second");
	});
});

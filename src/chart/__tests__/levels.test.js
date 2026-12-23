import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";

import { decimate } from "../../utils/decimation.js";
import { Levels } from "../levels.js";

const N = 100_000;
const x = Float32Array.from({ length: N }, (_, i) => i);
const y = Float32Array.from(x, (v) => Math.sin(v / 100) * 50 + (v % 7));
const RUNS = [0, 60_000, 61_000, 39_000];

describe("Levels", () => {
	/** @type {Levels} */
	let levels;
	/** @type {import("../levels.js").Level[]} */
	let dropped;
	beforeEach(() => {
		dropped = [];
		levels = new Levels(x, y, RUNS, 0, (level) => dropped.push(level));
	});
	const get = (min, max, { buckets = 100, log = false, moving = false } = {}) =>
		levels.get(min, max, buckets, log, moving);

	it("have at least the buckets asked for, and less than twice as many", () => {
		for (const max of [N, 30_000, 3000]) {
			const { width } = get(0, max);
			assert.ok(max / width >= 100 && max / width < 200);
		}
	});

	it("equal a decimation from scratch, however they came about", () => {
		get(0, N / 4);
		for (const max of [N / 2, N]) {
			const { width, min, ...level } = get(0, max);
			assert.equal(min, -Infinity);
			assert.deepEqual(
				{ x: level.x, y: level.y, runs: level.runs },
				decimate(x, y, RUNS, 0, -Infinity, Infinity, width, false),
			);
		}
	});

	it("are kept while the view moves within them", () => {
		const whole = get(0, N);
		assert.equal(get(100, N - 100), whole);
		assert.equal(get(N / 10, N / 10 + N * 0.9), whole);
		const part = get(50_000, 51_000);
		assert.equal(get(50_400, 51_400), part);
		assert.equal(get(49_600, 50_600), part);
		assert.notEqual(get(52_000, 53_000), part);
		assert.deepEqual(dropped, [part]);
		// The whole one is still there on the way back.
		assert.equal(get(0, N), whole);
	});

	it("stand in for finer and coarser ones during a movement", () => {
		const whole = get(0, N);
		assert.equal(get(20_000, 60_000, { moving: true }), whole);
		assert.notEqual(get(20_000, 60_000), whole);
		assert.notEqual(get(20_000, 23_000, { moving: true }), whole);
	});

	it("are not hoarded", () => {
		for (let buckets = 2; buckets < 2 ** 16; buckets *= 2) get(0, N, { buckets });
		assert.equal(levels.whole.size, 12);
		assert.equal(dropped.length, 3);
		// The biggest ones go.
		const kept = Math.max(
			...[...levels.whole.values()].map((level) => level.x.length),
		);
		for (const level of dropped) assert.ok(level.x.length >= kept);
	});

	it("start over when the axis changes its scale", () => {
		const linear = get(1, N);
		const log = get(1, N, { log: true });
		assert.deepEqual(dropped, [linear]);
		assert.ok(log.x[0] > 0);
		// Every sample of the first decades, as there are few.
		assert.deepEqual([...log.x.subarray(0, 9)], [1, 2, 3, 4, 5, 6, 7, 8, 9]);
		const part = get(100, 200, { log: true });
		assert.ok(part.min < 100 && part.min > 50 && part.max > 200);
		levels.clear();
		assert.equal(dropped.length, 3);
	});
});

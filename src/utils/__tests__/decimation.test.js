import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { decimate, logBucketIndex } from "../decimation.js";

/** The same numbers on every run. */
function noise(seed) {
	let s = seed;
	return () => {
		s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
		return s / 2 ** 32;
	};
}

/** Uneven steps in x, noise in y. */
function wobbly(n, { from = 0, seed = 1 } = {}) {
	const random = noise(seed);
	let at = from;
	const x = Float32Array.from({ length: n }, () => (at += random() * 2));
	const y = Float32Array.from({ length: n }, () => Math.round(random() * 40));
	return { x, y };
}

const ALL = [-Infinity, Infinity];

/** What to keep, found by looking at each bucket on its own. */
function expected(x, y, ref, width, log) {
	/** @type {Map<number, number[]>} */
	const buckets = new Map();
	x.forEach((v, i) => {
		const at = v + ref;
		if (Number.isNaN(y[i]) || (log && !(at > 0))) return;
		const k = log ? logBucketIndex(at, width) : Math.floor(at / width);
		buckets.set(k, [...(buckets.get(k) ?? []), i]);
	});
	return [...buckets.values()].flatMap((all) => {
		const ys = all.map((i) => y[i]);
		const low = all[ys.indexOf(Math.min(...ys))];
		const high = all[ys.indexOf(Math.max(...ys))];
		const keep = new Set([all[0], low, high, all[all.length - 1]]);
		return [...keep].sort((a, b) => a - b);
	});
}

const pairs = ({ x, y }) => Array.from(x, (v, i) => [v, y[i]]);
const at = (x, y, indices) => indices.map((i) => [x[i], y[i]]);

describe("decimate", () => {
	it("keeps the first, lowest, highest and last sample of each bucket", () => {
		const { x, y } = wobbly(5000);
		for (const ref of [0, 1e6])
			for (const width of [0.5, 16, 100, 1e5]) {
				const got = decimate(x, y, [0, 5000], ref, ...ALL, width, false);
				assert.deepEqual(pairs(got), at(x, y, expected(x, y, ref, width, false)));
			}
	});

	it("does so in decades on a log axis, from the first value above 0", () => {
		const { x, y } = wobbly(5000, { from: -100 });
		for (const width of [2 ** -8, 2 ** -3]) {
			const got = decimate(x, y, [0, 5000], 0, ...ALL, width, true);
			assert.deepEqual(pairs(got), at(x, y, expected(x, y, 0, width, true)));
			assert.ok(got.x[0] > 0);
		}
		const none = decimate(x, y, [0, 50], 0, ...ALL, 0.25, true);
		assert.deepEqual(none.runs, []);
	});

	it("makes a coarse result from a finer one", () => {
		const { x, y } = wobbly(20_000, { from: 1 });
		for (const log of [false, true]) {
			const width = log ? 2 ** -9 : 4;
			/** @param {{ x: Float32Array, y: Float32Array, runs: number[] }} from */
			const make = (from, factor) =>
				decimate(from.x, from.y, from.runs, 0, ...ALL, width * factor, log);
			const fine = make({ x, y, runs: [0, 8000, 8010, 11_990] }, 1);
			const direct = make({ x, y, runs: [0, 8000, 8010, 11_990] }, 8);
			assert.deepEqual(make(fine, 8), direct);
			assert.deepEqual(make(make(fine, 2), 8), direct);
		}
	});

	it("shows of a window what the whole shows there", () => {
		const { x, y } = wobbly(5000);
		const whole = pairs(decimate(x, y, [0, 5000], 0, ...ALL, 16, false));
		const part = pairs(decimate(x, y, [0, 5000], 0, 1000, 2000, 16, false));
		// Buckets that lie in it completely.
		const inside = (list) => list.filter(([v]) => v >= 1008 && v < 1984);
		assert.deepEqual(inside(part), inside(whole));
		// One sample beyond on each side, so the line reaches the edges.
		assert.ok(part[0][0] < 1000 && part[1][0] >= 992);
		assert.ok(part.at(-1)[0] >= 2000 && part.at(-2)[0] < 2000);
	});

	it("looks for the sample beyond behind missing ones", () => {
		const x = Float32Array.from({ length: 10 }, (_, i) => i);
		const y = Float32Array.of(5, NaN, NaN, 1, 2, 3, NaN, NaN, 9, 9);
		const got = decimate(x, y, [0, 10], 0, 3, 6, 1, false);
		assert.deepEqual(pairs(got), [
			[0, 5],
			[3, 1],
			[4, 2],
			[5, 3],
			[8, 9],
		]);
	});

	it("keeps gaps open and leaves out runs beyond the window", () => {
		const { x, y } = wobbly(3000);
		const runs = [0, 500, 510, 1, 520, 980, 1600, 1400];
		const all = decimate(x, y, runs, 0, ...ALL, 64, false);
		assert.equal(all.runs.length, runs.length);
		for (let r = 0; r < runs.length; r += 2) {
			const [from, count] = all.runs.slice(r, r + 2);
			const own = all.x.subarray(from, from + count);
			assert.equal(own[0], x[runs[r]]);
			assert.equal(own.at(-1), x[runs[r] + runs[r + 1] - 1]);
		}
		const some = decimate(x, y, runs, 0, x[600], x[1000], 64, false);
		assert.equal(some.runs.length, 2);
		assert.ok(some.x[0] >= x[520]);
	});

	it("needs no room to be reserved", () => {
		const n = 50_000;
		const x = Float32Array.from({ length: n }, (_, i) => i);
		const got = decimate(x, x, [0, n], 0, ...ALL, 1, false);
		assert.deepEqual(got.x, x);
	});

	it("gets on with widths that are no power of two", () => {
		const x = Float32Array.from({ length: 1000 }, (_, i) => i / 10);
		const got = decimate(x, x, [0, 1000], 0, ...ALL, 0.1, false);
		assert.ok(got.x.length > 900);
	});
});

describe("logBucketIndex", () => {
	it("puts an edge into the bucket that begins there", () => {
		for (const w of [1, 0.5, 2 ** -6, 2 ** -10])
			for (let k = -300; k < 300; k += 7)
				assert.equal(logBucketIndex(10 ** (k * w), w), k);
	});
});

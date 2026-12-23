#!/usr/bin/env node
/**
 * Measures the benchmarks and compares them with baseline.json; fails when one
 * got slower by more than the tolerance.
 *
 * Machines differ by a factor of two and more, and a busy one changes from
 * second to second. What counts is therefore not the time but the cost: the
 * time divided by that of a fixed piece of arithmetic measured right before
 * and after. Of all samples the fastest counts, for other work on the machine
 * can only make a sample slower. What still looks slower is measured again.
 *
 * The result has the form of the baseline: to accept it, copy
 * bench-result.json (from an idle machine, or CI's artifact) over
 * bench/baseline.json.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { benchmarks } from "./benchmarks.js";

/** CI's machines differ in more than the arithmetic tells. */
const TOLERANCE = 0.4;
const ATTEMPTS = 4;

/** The unit of cost. A change to it invalidates the baseline. */
function reference() {
	let sum = 0;
	for (let i = 1; i <= 200_000; i++) sum += Math.sqrt(i) * 0.5 - sum * 1e-6;
	return sum;
}

/**
 * Milliseconds of one call.
 * @param {() => unknown} fn
 * @param {number} budget milliseconds to spend
 */
function fastest(fn, budget) {
	/** @param {number} calls */
	const sample = (calls) => {
		const start = performance.now();
		for (let i = 0; i < calls; i++) fn();
		return performance.now() - start;
	};
	// A sample takes a millisecond at least, far more than the clock's error.
	let calls = 1;
	while (sample(calls) < 1) calls *= 2;
	let best = Infinity;
	const end = performance.now() + budget;
	for (let n = 0; n < 5 || performance.now() < end; n++)
		best = Math.min(best, sample(calls) / calls);
	return best;
}

/** @param {() => unknown} fn */
function cost(fn) {
	const before = fastest(reference, 50);
	const time = fastest(fn, 400);
	return time / Math.min(before, fastest(reference, 50));
}

/** @type {Record<string, number>} */
const baseline = JSON.parse(
	readFileSync(new URL("baseline.json", import.meta.url), "utf8"),
);
/** @type {Record<string, number>} */
const result = {};
/** @type {string[]} */
const slower = [];

for (const [name, fn] of Object.entries(benchmarks)) {
	const base = baseline[name];
	const isSlower = () => result[name] > base * (1 + TOLERANCE);
	result[name] = cost(fn);
	for (let n = 1; n < ATTEMPTS && isSlower(); n++)
		result[name] = Math.min(result[name], cost(fn));
	result[name] = Number(result[name].toPrecision(4));
	if (isSlower()) slower.push(name);
	const change = base
		? `${((result[name] / base - 1) * 100).toFixed(0)} %`
		: "new";
	console.log(
		name.padEnd(34),
		String(result[name]).padStart(10),
		change.padStart(8),
		isSlower() ? "SLOWER" : "",
	);
}

writeFileSync("bench-result.json", `${JSON.stringify(result, null, "\t")}\n`);
if (slower.length > 0) {
	console.error(
		`\nMore than ${TOLERANCE * 100} % slower than the baseline: ${slower.join(", ")}`,
	);
	process.exitCode = 1;
}

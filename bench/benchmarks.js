/**
 * The code that runs on every frame or once per row, on data the size users
 * bring. The names are the keys of baseline.json.
 */
import {
	computeDataSlice,
	computeDrawRanges,
	getOrComputeMonotonicity,
	getOrComputeSegments,
} from "../src/chart/seriesPrep.js";
import {
	findClosest,
	findFirstGE,
	findLastLE,
} from "../src/utils/binarySearch.js";
import {
	m4ByLogXFloat32,
	m4ByXFloat32,
	m4Float32,
	m4MergeOctave,
} from "../src/utils/decimation.js";
import { compileFormula } from "../src/utils/formula.js";

const MILLION = 1_000_000;

/** A rising x and a noisy sine, the same on every run (mulberry32). */
function makeSeries(n) {
	let seed = 12345;
	const random = () => {
		seed = (seed + 0x6d2b79f5) >>> 0;
		let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
	};
	return {
		x: Float32Array.from({ length: n }, (_, i) => i),
		y: Float32Array.from(
			{ length: n },
			(_, i) => Math.sin(i * 0.01) * 100 + (random() - 0.5) * 20,
		),
	};
}

const small = makeSeries(10_000);
const { x, y } = makeSeries(MILLION);
// A gap of 25 samples every 1000.
const gappy = y.map((v, i) => (i % 1000 < 25 ? NaN : v));

// The renderer hands its buffers in as well.
const out = { x: new Float32Array(16384), y: new Float32Array(16384) };

const segments = getOrComputeSegments(x, gappy, new WeakMap());
const ranges = [];

const level = m4ByXFloat32(x, y, 0, 0, MILLION, 64);
const levelX = level.x.slice();
const levelY = level.y.slice();

const COLUMNS = ["Time", "Value"];
const MIXED = "([Value] * 2 + sqrt(abs([Time]))) / max(1, [Value])";

/** Evaluates a formula for 100000 rows. */
function rows(formula) {
	const { createContext, evaluate } = compileFormula(formula, COLUMNS);
	const row = [1.5, 2.5];
	return () => {
		const context = createContext?.();
		for (let i = 0; i < 100_000; i++) {
			row[0] = i * 0.001;
			evaluate(row, context);
		}
	};
}

/** Runs `fn` at 1000 places all over the column. */
const everywhere = (fn) => () => {
	for (let i = 0; i < 1000; i++) fn((i * 7919) % MILLION);
};

/** @type {Record<string, () => void>} */
export const benchmarks = {
	"decimate 10k": () => m4Float32(small.x, small.y, 512, out),
	"decimate 1M": () => m4Float32(x, y, 2048, out),
	"decimate 1M by x": () =>
		m4ByXFloat32(x, y, 0, 0, MILLION, MILLION / 2048, out),
	"decimate 1% of 1M by x": () =>
		m4ByXFloat32(x, y, 0, 400_000, 410_000, 10, out),
	// x + 1, so that the column spans six decades.
	"decimate 1M by log x": () =>
		m4ByLogXFloat32(x, y, 1, 1, MILLION, 6 / 2048, out),
	"decimate 1% of 1M by log x": () =>
		m4ByLogXFloat32(x, y, 1, 10 ** 5.4, 10 ** 5.46, 6e-5, out),
	"merge an octave": () => m4MergeOctave(levelX, levelY, 0, 128),
	"is 1M rising": () => getOrComputeMonotonicity(x, new WeakMap()),
	"split 1M at gaps": () => getOrComputeSegments(x, gappy, new WeakMap()),
	"1000 visible slices of 1M": everywhere((at) =>
		computeDataSlice(x, at, at + 10_000, 0, true),
	),
	"1000 times the ranges between gaps": everywhere((at) =>
		computeDrawRanges(segments, true, at, at + 10_000, ranges),
	),
	"1000 times the first >=": everywhere((at) => findFirstGE(x, at, 0, MILLION)),
	"1000 times the last <=": everywhere((at) => findLastLE(x, at, 0, 0)),
	"1000 times the closest": everywhere((at) => findClosest(x, at, 0)),
	"compile a formula": () => compileFormula(MIXED, COLUMNS),
	"simple formula, 100k rows": rows("[Value] * 2 + 1"),
	"mixed formula, 100k rows": rows(MIXED),
};

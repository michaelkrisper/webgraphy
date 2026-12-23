/**
 * The code that runs on every frame or once per row, on data the size users
 * bring. The names are the keys of baseline.json.
 */
import { findRuns, isSorted, visibleRuns } from "../src/chart/runs.js";
import { buildScene } from "../src/chart/scene.js";
import { THEMES } from "../src/themes.js";
import {
	findClosest,
	findFirstGE,
	findLastLE,
} from "../src/utils/binarySearch.js";
import { decimate, m4Float32 } from "../src/utils/decimation.js";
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

const out = { x: new Float32Array(16384), y: new Float32Array(16384) };

const ALL = [0, MILLION];
const gaps = findRuns(x, gappy);
const level = decimate(x, y, ALL, 0, -Infinity, Infinity, 64, false);

/** Two date axes and four y axes, as busy as a plot gets. */
const context = {
	width: 1600,
	height: 900,
	padding: { left: 160, top: 20, right: 160, bottom: 140 },
	theme: THEMES.light,
	xAxes: [0, 1].map((i) => ({
		id: `axis-${i + 1}`,
		xMode: "date",
		showGrid: true,
		title: { text: "Time", color: "#000" },
		row: { top: i * 70, height: 70, tickY: 22, periodY: 38, titleY: 60 },
	})),
	yAxes: [0, 1, 2, 3].map((i) => ({
		id: `axis-${i + 1}`,
		isLeft: i < 2,
		showGrid: true,
		title: [{ text: "Value", color: "#000" }],
		strip: { left: [80, 0, 1440, 1520][i], width: 80 },
	})),
};
const DAY = 86_400;
const xRanges = [30, 400].map((days, i) => ({
	id: `axis-${i + 1}`,
	min: 1.7e9,
	max: 1.7e9 + days * DAY,
}));
const yRanges = [1, 20, 300, 4000].map((max, i) => ({
	id: `axis-${i + 1}`,
	min: -max,
	max,
}));
const measure = (text, size) => text.length * size * 0.6;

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
		decimate(x, y, ALL, 0, -Infinity, Infinity, MILLION / 2048, false),
	"decimate 1% of 1M by x": () =>
		decimate(x, y, ALL, 0, 400_000, 410_000, 10, false),
	// x + 1, so that the column spans six decades.
	"decimate 1M by log x": () =>
		decimate(x, y, ALL, 1, -Infinity, Infinity, 6 / 2048, true),
	"decimate 1% of 1M by log x": () =>
		decimate(x, y, ALL, 1, 10 ** 5.4, 10 ** 5.46, 6e-5, true),
	"decimate a level further": () =>
		decimate(level.x, level.y, level.runs, 0, -Infinity, Infinity, 128, false),
	// A view of its own each time, for the answer is remembered.
	"is 1M rising": () => isSorted(x.subarray()),
	"split 1M at gaps": () => findRuns(x.subarray(), gappy),
	"1000 times the visible runs": everywhere((at) =>
		visibleRuns(gaps, x, 0, at, at + 10_000),
	),
	"build a scene": () => buildScene(context, xRanges, yRanges, measure),
	"1000 times the first >=": everywhere((at) => findFirstGE(x, at, 0, MILLION)),
	"1000 times the last <=": everywhere((at) => findLastLE(x, at, 0, 0)),
	"1000 times the closest": everywhere((at) => findClosest(x, at, 0)),
	"compile a formula": () => compileFormula(MIXED, COLUMNS),
	"simple formula, 100k rows": rows("[Value] * 2 + 1"),
	"mixed formula, 100k rows": rows(MIXED),
};

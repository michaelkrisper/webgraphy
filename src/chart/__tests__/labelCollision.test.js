import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { setDisplayLocale } from "../../utils/displayFormat.js";
import { buildLabels, createLabelStringCache } from "../buildLabels.js";
import { buildXAxisLayout } from "../buildXAxisLayout.js";
import { LABEL_MIN_GAP, LabelCuller, labelExtent } from "../labelCollision.js";

import { computeXAxesMetrics } from "../xAxisMetrics.js";

const cullLabels = (labels, measure) => {
	const culler = new LabelCuller();
	return labels.filter((l) => culler.accept(l, measure(l)));
};

const fontSize = (l) =>
	Number.parseFloat(/(\d+(?:\.\d+)?)px/.exec(l.font)?.[1] ?? "10");

// Deliberately generous width estimate (wider than real sans-serif digits) so
// the assertions hold for any plausible font.
const measure = (l) =>
	l.text.length * fontSize(l) * (l.font.startsWith("bold") ? 0.68 : 0.62);

/** Full on-screen box of a label incl. chrome, mirroring rendererCore. */
function box(l) {
	const [left, right] = labelExtent(l, measure(l));
	const f = fontSize(l);
	const top = l.bg ? l.y - 12 : l.y - 0.8 * f;
	const bottom = l.bg ? l.y + 2 : l.y + 0.25 * f;
	return { left, right, top, bottom, text: l.text };
}

function overlapping(labels) {
	const boxes = labels.map(box);
	const hits = [];
	for (let i = 0; i < boxes.length; i++) {
		for (let j = i + 1; j < boxes.length; j++) {
			const a = boxes[i];
			const b = boxes[j];
			if (
				a.left < b.right &&
				b.left < a.right &&
				a.top < b.bottom &&
				b.top < a.bottom
			) {
				hits.push(`${a.text} x ${b.text}`);
			}
		}
	}
	return hits;
}

const ts = (...args) => new Date(...args).getTime() / 1000;

const WIDTH = 1060;
const HEIGHT = 900;

function sceneLabels(
	axes,
	padding = { top: 20, right: 150, bottom: 0, left: 182 },
) {
	const metrics = computeXAxesMetrics(
		axes.map((_, i) => ({ id: `axis-${i + 1}`, xMode: "date" })),
	);
	const pad = {
		...padding,
		bottom: metrics.reduce((s, m) => s + m.height, 0),
	};
	const chartWidth = WIDTH - pad.left - pad.right;
	const layouts = axes.map((a, i) =>
		buildXAxisLayout(
			{
				id: `axis-${i + 1}`,
				name: a.title,
				min: a.min,
				max: a.max,
				showGrid: false,
				xMode: "date",
			},
			chartWidth,
			"#444",
			undefined,
			undefined,
			[],
		),
	);
	const ctx = {
		width: WIDTH,
		height: HEIGHT,
		padding: pad,
		axisLayout: {},
		xAxesMetrics: metrics,
		labelColor: "#444",
		secLabelBg: "#fff",
		fontFamily: "sans-serif",
		leftOffsets: {},
		rightOffsets: {},
		seriesByXAxisId: {},
		seriesByYAxisId: {},
	};
	return buildLabels(layouts, [], ctx, createLabelStringCache());
}

const texts = (labels) => labels.map((l) => l.text);

describe("labelExtent", () => {
	it("anchors by alignment", () => {
		const base = { x: 100, y: 0 };
		assert.deepEqual(labelExtent({ ...base, align: "left" }, 40), [100, 140]);
		assert.deepEqual(labelExtent({ ...base, align: "center" }, 40), [80, 120]);
		assert.deepEqual(labelExtent({ ...base, align: "right" }, 40), [60, 100]);
	});

	it("includes background padding and the separator stroke", () => {
		assert.deepEqual(
			labelExtent(
				{ x: 105, align: "left", bg: "#fff", tick: { x: 100, color: "#000" } },
				40,
			),
			[99, 147],
		);
	});
});

describe("LabelCuller", () => {
	const lbl = (x, cullGroup) => ({
		text: "",
		color: "#000",
		font: "10px sans-serif",
		x,
		y: 0,
		align: "left",
		baseline: "alphabetic",
		cullGroup,
	});

	it("drops a later label that comes within the minimum gap of a kept one", () => {
		const c = new LabelCuller();
		assert.equal(c.accept(lbl(0, "g"), 50), true);
		assert.equal(c.accept(lbl(50 + LABEL_MIN_GAP - 1, "g"), 50), false);
		assert.equal(c.accept(lbl(50 + LABEL_MIN_GAP, "g"), 50), true);
	});

	it("only culls within a group and never ungrouped labels", () => {
		const c = new LabelCuller();
		assert.equal(c.accept(lbl(0, "a"), 50), true);
		assert.equal(c.accept(lbl(10, "b"), 50), true);
		assert.equal(c.accept(lbl(10), 50), true);
		assert.equal(c.accept(lbl(10), 50), true);
	});

	it("forgets accepted labels on reset", () => {
		const c = new LabelCuller();
		assert.equal(c.accept(lbl(0, "g"), 50), true);
		c.reset();
		assert.equal(c.accept(lbl(10, "g"), 50), true);
	});
});

describe("x-axis period labels never overlap", () => {
	// The reported cases were German labels; widths depend on the locale.
	before(() => setDisplayLocale("de-DE"));
	after(() => setDisplayLocale("en-US"));

	it("hides the pinned leading month when the next boundary is too close (12/2025|01/2026)", () => {
		// Auto-scale padding puts the axis start a few hours before the first
		// month boundary, so "12/2025" would be pinned right next to "01/2026".
		const raw = sceneLabels([
			{ min: ts(2025, 11, 31, 18), max: ts(2026, 0, 8, 6), title: "Timestamp" },
		]);
		assert.ok(texts(raw).includes("12/2025") && texts(raw).includes("01/2026"));
		assert.notDeepEqual(overlapping(raw), []);

		const shown = cullLabels(raw, measure);
		assert.ok(texts(shown).includes("01/2026"));
		assert.ok(!texts(shown).includes("12/2025"));
		assert.deepEqual(overlapping(shown), []);
	});

	it("keeps the pinned leading month when there is room before the next boundary", () => {
		const shown = cullLabels(
			sceneLabels([
				{ min: ts(2025, 11, 10), max: ts(2026, 0, 20), title: "Timestamp" },
			]),
			measure,
		);
		assert.ok(
			texts(shown).includes("12/2025") && texts(shown).includes("01/2026"),
		);
		assert.deepEqual(overlapping(shown), []);
	});

	it("drops the pinned day when a day boundary sits exactly on the left edge (81.02.2025)", () => {
		const raw = sceneLabels([
			{ min: ts(2025, 1, 1), max: ts(2025, 1, 1, 0, 33), title: "time" },
		]);
		const pinnedAndEdge = raw.filter((l) => l.bg && l.x === 182 + 5);
		assert.deepEqual(texts(pinnedAndEdge).sort(), ["01.02.2025", "31.01.2025"]);

		const shown = cullLabels(raw, measure);
		assert.ok(texts(shown).includes("01.02.2025"));
		assert.ok(!texts(shown).includes("31.01.2025"));
		assert.deepEqual(overlapping(shown), []);
	});

	it("keeps two stacked date axes (tick, period, title rows) clear of each other", () => {
		const shown = cullLabels(
			sceneLabels([
				{ min: ts(2025, 11, 31, 18), max: ts(2026, 0, 8, 6), title: "Timestamp" },
				{ min: ts(2025, 1, 1), max: ts(2025, 1, 1, 0, 33), title: "time" },
			]),
			measure,
		);
		assert.equal(texts(shown).filter((t) => t === "Timestamp").length, 1);
		assert.deepEqual(overlapping(shown), []);
	});

	for (const [_, min, max] of [
		["hours", ts(2025, 2, 30, 20), ts(2025, 2, 31, 4)],
		["days", ts(2025, 0, 30), ts(2025, 2, 2)],
		["weeks", ts(2024, 0, 1), ts(2025, 6, 1)],
		["months", ts(2015, 0, 1), ts(2025, 0, 1)],
		["decades", ts(1900, 0, 1), ts(2025, 0, 1)],
	])
		it(`leaves no overlapping labels over a ${_} range`, () => {
			for (let shift = 0; shift < 1; shift += 0.125) {
				const d = (max - min) * shift;
				const shown = cullLabels(
					sceneLabels([{ min: min + d, max: max + d, title: "t" }]),
					measure,
				);
				assert.deepEqual(overlapping(shown), []);
			}
		});
});

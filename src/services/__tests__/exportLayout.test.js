import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { near } from "../../__tests__/assertions.js";

import {
	estimateTextWidth,
	fitText,
	LEGEND,
	layoutDecorations,
	legendEntries,
	measureLegend,
	measureLegendRows,
	TITLE,
} from "../exportLayout.js";

const rectsIntersect = (a, b) =>
	b !== undefined &&
	a.x < b.x + b.width &&
	b.x < a.x + a.width &&
	a.y < b.y + b.height &&
	b.y < a.y + a.height;

const series = (o) => ({
	sourceId: "ds",
	name: o.id,
	yColumn: "y",
	yAxisId: "axis-1",
	pointStyle: "none",
	pointColor: "#000",
	lineStyle: "solid",
	lineColor: "#000",
	...o,
});

const entries = (n, name = "Series") =>
	Array.from({ length: n }, (_, i) =>
		series({ id: `s${i}`, name: `${name} ${i}` }),
	);

// Two left axes (2 × 50 px), one right axis (60 px), three stacked x axes.
const AXES = { left: 100, right: 60, xAxes: 3 };
const basePadding = {
	top: 20,
	right: 20 + AXES.right,
	bottom: 60 + (AXES.xAxes - 1) * 60,
	left: 20 + AXES.left,
};

/** The regions the axes draw into, for the final padding. */
const axisRegions = (width, height, p) => {
	const plot = {
		x: p.left,
		y: p.top,
		width: width - p.left - p.right,
		height: height - p.top - p.bottom,
	};
	return {
		plot,
		leftGutter: {
			x: p.left - AXES.left,
			y: p.top,
			width: AXES.left,
			height: plot.height,
		},
		// Right axes plus the 8 px overhang of axis lines and zero-line arrows.
		rightGutter: {
			x: plot.x + plot.width,
			y: p.top,
			width: Math.max(AXES.right, 8),
			height: plot.height,
		},
		// Ticks, labels and titles of every stacked x axis, plus the arrow above.
		xAxes: {
			x: p.left,
			y: plot.y + plot.height,
			width: plot.width + 8,
			height: p.bottom,
		},
		topArrow: { x: p.left, y: p.top - 8, width: plot.width, height: 8 },
	};
};

const expectClear = (box, regions) => {
	for (const [name, r] of Object.entries(regions))
		assert.equal(rectsIntersect(box, r), false, `overlaps ${name}`);
};

const contains = (outer, inner) =>
	inner.x >= outer.x &&
	inner.y >= outer.y &&
	inner.x + inner.width <= outer.x + outer.width &&
	inner.y + inner.height <= outer.y + outer.height;

describe("legendEntries", () => {
	it("lists only drawn series, in order, with their styles", () => {
		const result = legendEntries([
			series({
				id: "a",
				name: "Alpha",
				lineStyle: "dashed",
				pointStyle: "circle",
			}),
			series({ id: "hidden", hidden: true }),
			series({ id: "nothing", lineStyle: "none", pointStyle: "none" }),
			series({
				id: "pts",
				lineStyle: "none",
				pointStyle: "cross",
				pointColor: "#f00",
			}),
		]);
		assert.partialDeepStrictEqual(result, [
			{
				id: "a",
				name: "Alpha",
				lineColor: "#000",
				lineStyle: "dashed",
				pointColor: "#000",
				pointStyle: "circle",
			},
			{
				id: "pts",
				name: "pts",
				lineColor: "#000",
				lineStyle: "none",
				pointColor: "#f00",
				pointStyle: "cross",
			},
		]);
	});
});

describe("fitText", () => {
	const mono = (t, px) => t.length * px;
	it("keeps text that fits", () => {
		assert.equal(fitText("abc", 30, mono, 10), "abc");
	});
	it("shortens with an ellipsis", () => {
		assert.equal(fitText("abcdefgh", 50, mono, 10), "abcd…");
	});
	it("returns nothing when not even one character fits", () => {
		assert.equal(fitText("abc", 5, mono, 10), "");
	});
});

describe("measureLegend", () => {
	it("stacks entries in one column while they fit", () => {
		const b = measureLegend(entries(3), 500, estimateTextWidth);
		assert.deepEqual([b.rows, b.columns], [3, 1]);
		assert.equal(b.height, 3 * LEGEND.rowHeight + 2 * LEGEND.padY);
		assert.equal(b.width, b.columnWidth);
	});

	it("flows into further columns when too tall", () => {
		const b = measureLegend(
			entries(10),
			4 * LEGEND.rowHeight + 2 * LEGEND.padY,
			estimateTextWidth,
		);
		assert.deepEqual([b.rows, b.columns], [4, 3]);
		assert.equal(b.width, 3 * b.columnWidth);
	});

	it("truncates very long names", () => {
		const b = measureLegend(
			[series({ id: "x", name: "y".repeat(200) })],
			500,
			estimateTextWidth,
		);
		assert.equal(b.items[0].label.endsWith("…"), true);
		assert.ok(
			estimateTextWidth(b.items[0].label, LEGEND.fontPx) <= LEGEND.maxLabelWidth,
		);
	});
});

describe("layoutDecorations", () => {
	const W = 1000;
	const H = 700;
	const run = (o) =>
		layoutDecorations({
			width: W,
			height: H,
			padding: basePadding,
			rightAxesWidth: AXES.right,
			entries: [],
			legendPosition: null,
			...o,
		});

	it("reserves nothing without title or legend", () => {
		const d = run({ entries: entries(3) });
		assert.deepEqual(d.reserve, { top: 0, right: 0 });
		assert.deepEqual(d.padding, basePadding);
		assert.equal(d.legend, undefined);
		assert.equal(d.title, undefined);
	});

	it("puts the title above the plot without touching any axis", () => {
		const d = run({ title: "  Pressure over time  " });
		assert.equal(d.reserve.top, TITLE.blockHeight);
		assert.equal(d.title?.text, "Pressure over time");
		const box = d.title?.box;
		assert.ok(box.y >= 0);
		expectClear(box, axisRegions(W, H, d.padding));
		// Centred over the plot area.
		const { plot } = axisRegions(W, H, d.padding);
		near(box.x + box.width / 2, plot.x + plot.width / 2);
	});

	it("keeps an overlong title inside the image", () => {
		const d = run({ title: "T".repeat(400) });
		const box = d.title?.box;
		assert.equal(d.title?.text.endsWith("…"), true);
		assert.ok(box.x >= 0);
		assert.ok(box.x + box.width <= W);
	});

	for (const pos of ["top-right", "top-left", "bottom-right", "bottom-left"])
		it(`places a ${pos} legend inside the plot area`, () => {
			const d = run({ entries: entries(3), legendPosition: pos, title: "T" });
			assert.equal(d.legend?.placement, pos);
			assert.equal(d.reserve.right, 0);
			const { plot, ...axes } = axisRegions(W, H, d.padding);
			const box = d.legend?.box;
			assert.equal(contains(plot, box), true);
			expectClear(box, axes);
			assert.equal(rectsIntersect(box, d.title?.box), false);
			const inset = LEGEND.inset;
			if (pos.endsWith("left")) assert.equal(box.x, plot.x + inset);
			else assert.equal(box.x + box.width, plot.x + plot.width - inset);
			if (pos.startsWith("top")) assert.equal(box.y, plot.y + inset);
			else assert.equal(box.y + box.height, plot.y + plot.height - inset);
		});

	it("reserves a column right of the right axes for an outside legend", () => {
		const d = run({
			entries: entries(4),
			legendPosition: "outside-right",
			title: "T",
		});
		const box = d.legend?.box;
		assert.equal(d.reserve.right, box.width + LEGEND.gap);
		const regions = axisRegions(W, H, d.padding);
		expectClear(box, regions);
		assert.ok(box.x >= regions.rightGutter.x + AXES.right);
		assert.ok(box.x + box.width <= W);
		assert.equal(box.y, d.padding.top);
		assert.equal(rectsIntersect(box, d.title?.box), false);
	});

	it("auto keeps a small legend top-right, as on screen", () => {
		assert.equal(
			run({ entries: entries(3), legendPosition: "auto" }).legend?.placement,
			"top-right",
		);
	});

	it("auto moves a legend that would bury the data outside", () => {
		const d = run({ entries: entries(40), legendPosition: "auto" });
		assert.equal(d.legend?.placement, "outside-right");
		assert.ok(d.legend?.block.columns > 1);
		expectClear(d.legend?.box, axisRegions(W, H, d.padding));
	});

	for (const pos of ["bottom-left", "outside-right", "auto"])
		it(`moves a ${pos} legend that does not fit into a band above the plot`, () => {
			const width = 420;
			const d = run({
				entries: entries(5, "A very long series name that goes on"),
				legendPosition: pos,
				width,
				title: "Narrow figure",
			});
			assert.equal(d.legend?.placement, "top");
			assert.equal(d.reserve.right, 0);
			const box = d.legend?.box;
			assert.equal(d.reserve.top, TITLE.blockHeight + box.height);
			assert.ok(box.x >= 0);
			assert.ok(box.x + box.width <= width);
			expectClear(box, axisRegions(width, H, d.padding));
			assert.equal(rectsIntersect(box, d.title?.box), false);
			// The plot keeps its full width; only its top moves down.
			assert.equal(d.padding.right, basePadding.right);
		});

	it("flows a top band legend in rows", () => {
		const b = measureLegendRows(entries(5), 250, estimateTextWidth);
		assert.equal(b.flow, "row");
		assert.equal(b.columns, Math.floor(250 / b.columnWidth));
		assert.equal(b.rows, Math.ceil(5 / b.columns));
		assert.ok(b.width <= 250);
	});

	it("puts a top band at the image top when there is no title", () => {
		const d = run({
			entries: entries(5, "A very long series name that goes on"),
			legendPosition: "top-right",
			width: 420,
		});
		assert.equal(d.legend?.placement, "top");
		assert.equal(d.legend?.box.y, TITLE.top);
		expectClear(d.legend?.box, axisRegions(420, H, d.padding));
	});

	it("shows no legend when no series is drawn", () => {
		assert.equal(run({ entries: [], legendPosition: "auto" }).legend, undefined);
	});
});

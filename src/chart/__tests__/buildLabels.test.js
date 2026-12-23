import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { buildLabels, createLabelStringCache } from "../buildLabels.js";

const xAxesMetrics = [
	{
		id: "x1",
		cumulativeOffset: 0,
		labelBottom: 10,
		secLabelBottom: 25,
		titleBottom: 40,
		height: 50,
		total: 50,
	},
];

const baseCtx = {
	width: 800,
	height: 600,
	padding: { top: 10, right: 10, bottom: 10, left: 10 },
	axisLayout: { y1: { total: 40, label: 30 } },
	xAxesMetrics,
	labelColor: "#444",
	secLabelBg: "#555",
	fontFamily: "sans-serif",
	leftOffsets: {},
	rightOffsets: {},
	seriesByXAxisId: {},
	seriesByYAxisId: {},
};

const xAxis = (over = {}) => ({
	id: "x1",
	position: "bottom",
	min: 0,
	max: 100,
	ticks: { result: [0, 50, 100], precision: 0 },
	title: "X Axis Title",
	color: "",
	showGrid: false,
	...over,
});

const yAxis = (over = {}) => ({
	id: "y1",
	position: "left",
	min: 0,
	max: 100,
	ticks: [0, 50, 100],
	precision: 0,
	name: "Y",
	color: "#888",
	showGrid: false,
	...over,
});

describe("buildLabels", () => {
	it("emits tick labels and titles for x and y axes", () => {
		const cache = createLabelStringCache();
		const labels = buildLabels([xAxis()], [yAxis()], baseCtx, cache);

		const texts = labels.map((l) => l.text);
		assert.ok(texts.includes("X Axis Title"));
		assert.equal(texts.filter((t) => t === "50").length, 2); // x + y tick

		const xTitle = labels.find((l) => l.text === "X Axis Title");
		assert.equal(xTitle?.align, "center");
		assert.equal(xTitle?.font, "bold 12px sans-serif");

		const yTick = labels.find((l) => l.baseline === "middle" && l.text === "50");
		assert.equal(yTick?.align, "right"); // left-positioned axis
	});

	it("filters ticks outside the visible range", () => {
		const cache = createLabelStringCache();
		const labels = buildLabels(
			[
				xAxis({
					ticks: { result: [-50, 150], precision: 0 },
				}),
			],
			[yAxis({ ticks: [-50, 150] })],
			baseCtx,
			cache,
		);
		const texts = labels.map((l) => l.text);
		assert.ok(!texts.includes("-50"));
		assert.ok(!texts.includes("150"));
	});

	it("emits secondary labels with background and separator chrome", () => {
		const cache = createLabelStringCache();
		const labels = buildLabels(
			[
				xAxis({
					ticks: {
						result: [0, 50, 100],
						precision: 0,
						secondaryLabels: [
							{ timestamp: 0, label: "Jan 1" },
							{ timestamp: 60, label: "Jan 2" },
						],
					},
				}),
			],
			[],
			baseCtx,
			cache,
		);
		const jan1 = labels.find((l) => l.text === "Jan 1");
		const jan2 = labels.find((l) => l.text === "Jan 2");
		assert.equal(jan1?.bg, "#555");
		assert.equal(jan1?.tick, undefined); // starts at the left edge
		assert.equal(jan2?.bg, "#555");
		assert.ok(jan2?.tick?.x > baseCtx.padding.left);
		assert.equal(jan1?.font, "bold 10px sans-serif");
	});

	it("groups the period row for culling and emits the pinned label last", () => {
		const labels = buildLabels(
			[
				xAxis({
					min: 10,
					ticks: {
						result: [],
						precision: 0,
						secondaryLabels: [
							{ timestamp: 0, label: "P0" },
							{ timestamp: 20, label: "P1" },
							{ timestamp: 60, label: "P2" },
						],
					},
				}),
			],
			[],
			baseCtx,
			createLabelStringCache(),
		);
		const sec = labels.filter((l) => l.bg);
		assert.deepEqual(
			sec.map((l) => l.text),
			["P1", "P2", "P0"],
		);
		assert.deepEqual(new Set(sec.map((l) => l.cullGroup)), new Set(["sec:x1"]));
		assert.equal(sec[2].x, baseCtx.padding.left + 5);
		assert.equal(
			labels.find((l) => l.text === "X Axis Title")?.cullGroup,
			undefined,
		);
	});

	it("maps category ticks to their names", () => {
		const cache = createLabelStringCache();
		const labels = buildLabels(
			[
				xAxis({
					min: 0,
					max: 2,
					ticks: { result: [0, 1, 2], precision: 0 },
					categoryLabels: ["CatA", "CatB", "CatC"],
					categoryTicks: [0, 1, 2],
				}),
			],
			[
				yAxis({
					min: 0,
					max: 2,
					ticks: [0, 1, 2],
					categoryLabels: ["CatY1", "CatY2", "CatY3"],
				}),
			],
			baseCtx,
			cache,
		);
		const texts = labels.map((l) => l.text);
		assert.ok(texts.includes("CatB"));
		assert.ok(texts.includes("CatY2"));
	});

	it("builds a rotated multi-color composite y title from its series", () => {
		const cache = createLabelStringCache();
		const ctx = {
			...baseCtx,
			seriesByYAxisId: {
				y1: [
					{ name: "S1", lineColor: "red", yColumn: "c1" },
					{ name: "S2", lineColor: "blue", yColumn: "c2" },
				],
			},
		};
		const labels = buildLabels([], [yAxis()], ctx, cache);
		const title = labels.find((l) => l.segments);
		assert.equal(title?.rot, -1); // left axis reads bottom-up
		assert.deepEqual(
			title?.segments?.map((s) => s.text),
			["S1", " / ", "S2"],
		);
		assert.deepEqual(
			title?.segments?.map((s) => s.color),
			["red", "#444", "blue"],
		);

		const right = buildLabels(
			[],
			[yAxis({ position: "right" })],
			ctx,
			cache,
		).find((l) => l.segments);
		assert.equal(right?.rot, 1);
	});

	it("draws a custom y title in place of the series names", () => {
		const cache = createLabelStringCache();
		const series = (lineColor) => ({
			name: "S",
			lineColor,
			yColumn: "c",
		});
		const titleOf = (onAxis) =>
			buildLabels(
				[],
				[yAxis({ title: "Power" })],
				{ ...baseCtx, seriesByYAxisId: { y1: onAxis } },
				cache,
			).find((l) => l.segments)?.segments;
		// One run, in the series colour while they all share one.
		assert.deepEqual(titleOf([series("red"), series("red")]), [
			{ text: "Power", color: "red" },
		]);
		assert.deepEqual(titleOf([series("red"), series("blue")]), [
			{ text: "Power", color: "#444" },
		]);
		// No series, no title, custom or not.
		assert.equal(titleOf([]), undefined);
	});

	it("colors the x title by the single series color on that axis", () => {
		const cache = createLabelStringCache();
		const ctx = {
			...baseCtx,
			seriesByXAxisId: {
				x1: [{ name: "S1", lineColor: "red", yColumn: "c1" }],
			},
		};
		const labels = buildLabels([xAxis()], [], ctx, cache);
		assert.equal(labels.find((l) => l.text === "X Axis Title")?.color, "red");
	});

	it("evicts stale label-string cache entries between frames", () => {
		const cache = createLabelStringCache();
		buildLabels([xAxis()], [], baseCtx, cache);
		assert.equal(cache.byAxis.has("x:x1|0"), true);

		buildLabels(
			[
				xAxis({
					ticks: { result: [0, 50, 100], precision: 1 },
				}),
			],
			[],
			baseCtx,
			cache,
		);
		assert.equal(cache.byAxis.has("x:x1|0"), false);
		assert.equal(cache.byAxis.has("x:x1|1"), true);
	});
});

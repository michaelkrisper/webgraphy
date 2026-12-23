import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { near } from "../../__tests__/assertions.js";

import { buildFrameScene, createFrameSceneCaches } from "../frameScene.js";

const ctx = {
	dpr: 1,
	width: 800,
	height: 600,
	padding: { top: 10, right: 10, bottom: 60, left: 10 },
	axisLayout: { "axis-1": { total: 40, label: 30 } },
	xAxesMetrics: [
		{
			id: "axis-1",
			height: 50,
			labelBottom: 10,
			secLabelBottom: 25,
			titleBottom: 40,
			cumulativeOffset: 0,
		},
	],
	leftOffsets: {},
	rightOffsets: {},
	axisColor: "#3a3a35",
	zeroLineColor: "#a09c93",
	gridColor: "#ececea",
	plotBg: "#ffffff",
	labelColor: "#6b6760",
	secLabelBg: "rgba(255,255,255,0.93)",
	fontFamily: "sans-serif",
	seriesByXAxisId: {},
	seriesByYAxisId: {
		"axis-1": [{ name: "Temp", yColumn: "t", lineColor: "#4589ff" }],
	},
	xAxesMeta: [
		{
			id: "axis-1",
			name: "",
			showGrid: true,
			xMode: "numeric",
			columnNames: ["Time"],
		},
	],
	yAxesMeta: [
		{
			id: "axis-1",
			name: "Axis 1",
			color: "#475569",
			position: "left",
			showGrid: true,
		},
	],
};

const axis = ([min, max]) => [{ id: "axis-1", min, max }];

describe("buildFrameScene", () => {
	it("derives overlay geometry and labels from viewport ranges", () => {
		const caches = createFrameSceneCaches();
		const scene = buildFrameScene(ctx, axis([0, 100]), axis([0, 50]), caches);

		assert.ok(scene.overlay.packedLen > 0);
		assert.ok(scene.overlay.groups.length > 0);

		const texts = scene.labels.map((l) => l.text);
		assert.ok(texts.includes("50")); // x tick
		assert.ok(texts.includes("Time")); // default x title from column names
		const yTitle = scene.labels.find((l) => l.segments);
		assert.equal(yTitle?.segments?.[0].text, "Temp");

		assert.equal(scene.xLayouts[0].min, 0);
		assert.equal(scene.yLayouts[0].max, 50);
	});

	it("draws a custom y title from the axis meta", () => {
		const titled = {
			...ctx,
			yAxesMeta: [{ ...ctx.yAxesMeta[0], title: "Air" }],
		};
		const scene = buildFrameScene(
			titled,
			axis([0, 100]),
			axis([0, 50]),
			createFrameSceneCaches(),
		);
		assert.equal(scene.yLayouts[0].title, "Air");
		assert.deepEqual(scene.labels.find((l) => l.segments)?.segments, [
			{ text: "Air", color: "#4589ff" },
		]);
	});

	it("caches per-axis layouts across frames with unchanged ranges", () => {
		const caches = createFrameSceneCaches();
		const a = buildFrameScene(ctx, axis([0, 100]), axis([0, 50]), caches);
		const b = buildFrameScene(ctx, axis([0, 100]), axis([0, 50]), caches);
		assert.equal(b.xLayouts[0], a.xLayouts[0]);
		assert.equal(b.yLayouts[0], a.yLayouts[0]);

		// Range change recomputes; a new context wipes the caches.
		const c = buildFrameScene(ctx, axis([0, 200]), axis([0, 50]), caches);
		assert.notEqual(c.xLayouts[0], a.xLayouts[0]);
		assert.equal(c.yLayouts[0], a.yLayouts[0]);
		const d = buildFrameScene({ ...ctx }, axis([0, 200]), axis([0, 50]), caches);
		assert.notEqual(d.yLayouts[0], a.yLayouts[0]);
	});

	it("emits date ticks with secondary labels for date-mode x axes", () => {
		const caches = createFrameSceneCaches();
		const dateCtx = {
			...ctx,
			xAxesMeta: [{ ...ctx.xAxesMeta[0], xMode: "date" }],
		};
		// Two days in epoch seconds.
		const t0 = Math.floor(new Date(2026, 0, 1).getTime() / 1000);
		const scene = buildFrameScene(
			dateCtx,
			axis([t0, t0 + 2 * 86400]),
			axis([0, 50]),
			caches,
		);
		const secondary = scene.labels.filter((l) => l.bg);
		assert.ok(secondary.length > 0);
	});
});

describe("buildFrameScene log axes", () => {
	const logCtx = {
		...ctx,
		xAxesMeta: [{ ...ctx.xAxesMeta[0], scale: "log" }],
		yAxesMeta: [{ ...ctx.yAxesMeta[0], scale: "log" }],
	};

	it("lays out decade ticks, minor ticks, and log labels", () => {
		const scene = buildFrameScene(
			logCtx,
			axis([1, 1e6]),
			axis([0.001, 10]),
			createFrameSceneCaches(),
		);
		const x = scene.xLayouts[0];
		assert.equal(x.scale, "log");
		assert.ok(x.ticks.result.includes(1000));
		assert.ok(x.ticks.minorTicks?.length > 0);
		const y = scene.yLayouts[0];
		assert.ok(y.ticks.includes(0.01));
		assert.ok(y.minorTicks?.length > 0);

		const texts = scene.labels.map((l) => l.text);
		assert.ok(texts.includes("0.001"));
		assert.ok(texts.includes("10⁶"));

		// Decades sit evenly spaced: 10 is 1/6 of the way along [1, 1e6].
		const chartWidth = ctx.width - ctx.padding.left - ctx.padding.right;
		const ten = scene.labels.find((l) => l.text === "10");
		near(ten?.x, ctx.padding.left + chartWidth / 6);
	});

	it("draws a lighter minor-grid group beneath the major grid", () => {
		const scene = buildFrameScene(
			logCtx,
			axis([1, 1e6]),
			axis([0.001, 10]),
			createFrameSceneCaches(),
		);
		const alphas = scene.overlay.groups
			.filter((g) => g.topology === "LINES")
			.map((g) => g.rgba[3]);
		assert.ok(alphas.includes(0.4));
		const minor = scene.overlay.groups.find((g) => g.rgba[3] === 0.4);
		const major = scene.overlay.groups.find(
			(g, i) => i > 0 && g.topology === "LINES" && g.rgba[3] === 1,
		);
		assert.ok(minor.offset < major.offset);
		const finite = Array.from(
			scene.overlay.packed.subarray(0, scene.overlay.packedLen),
		).every(Number.isFinite);
		assert.equal(finite, true);
	});
});

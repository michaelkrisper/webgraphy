import { describe, expect, it } from "vitest";
import {
	buildFrameScene,
	createFrameSceneCaches,
	type SceneContext,
} from "../frameScene";

const ctx: SceneContext = {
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

const axis = ([min, max]: [number, number]) => [{ id: "axis-1", min, max }];

describe("buildFrameScene", () => {
	it("derives overlay geometry and labels from viewport ranges", () => {
		const caches = createFrameSceneCaches();
		const scene = buildFrameScene(ctx, axis([0, 100]), axis([0, 50]), caches);

		expect(scene.overlay.packedLen).toBeGreaterThan(0);
		expect(scene.overlay.groups.length).toBeGreaterThan(0);

		const texts = scene.labels.map((l) => l.text);
		expect(texts).toContain("50"); // x tick
		expect(texts).toContain("Time"); // default x title from column names
		const yTitle = scene.labels.find((l) => l.segments);
		expect(yTitle?.segments?.[0].text).toBe("Temp");

		expect(scene.xLayouts[0].min).toBe(0);
		expect(scene.yLayouts[0].max).toBe(50);
	});

	it("draws a custom y title from the axis meta", () => {
		const titled: SceneContext = {
			...ctx,
			yAxesMeta: [{ ...ctx.yAxesMeta[0], title: "Air" }],
		};
		const scene = buildFrameScene(
			titled,
			axis([0, 100]),
			axis([0, 50]),
			createFrameSceneCaches(),
		);
		expect(scene.yLayouts[0].title).toBe("Air");
		expect(scene.labels.find((l) => l.segments)?.segments).toEqual([
			{ text: "Air", color: "#4589ff" },
		]);
	});

	it("caches per-axis layouts across frames with unchanged ranges", () => {
		const caches = createFrameSceneCaches();
		const a = buildFrameScene(ctx, axis([0, 100]), axis([0, 50]), caches);
		const b = buildFrameScene(ctx, axis([0, 100]), axis([0, 50]), caches);
		expect(b.xLayouts[0]).toBe(a.xLayouts[0]);
		expect(b.yLayouts[0]).toBe(a.yLayouts[0]);

		// Range change recomputes; a new context wipes the caches.
		const c = buildFrameScene(ctx, axis([0, 200]), axis([0, 50]), caches);
		expect(c.xLayouts[0]).not.toBe(a.xLayouts[0]);
		expect(c.yLayouts[0]).toBe(a.yLayouts[0]);
		const d = buildFrameScene({ ...ctx }, axis([0, 200]), axis([0, 50]), caches);
		expect(d.yLayouts[0]).not.toBe(a.yLayouts[0]);
	});

	it("emits date ticks with secondary labels for date-mode x axes", () => {
		const caches = createFrameSceneCaches();
		const dateCtx: SceneContext = {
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
		expect(secondary.length).toBeGreaterThan(0);
	});
});

describe("buildFrameScene log axes", () => {
	const logCtx: SceneContext = {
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
		expect(x.scale).toBe("log");
		expect(x.ticks.result).toContain(1000);
		expect(x.ticks.minorTicks?.length).toBeGreaterThan(0);
		const y = scene.yLayouts[0];
		expect(y.ticks).toContain(0.01);
		expect(y.minorTicks?.length).toBeGreaterThan(0);

		const texts = scene.labels.map((l) => l.text);
		expect(texts).toContain("0.001");
		expect(texts).toContain("10⁶");

		// Decades sit evenly spaced: 10 is 1/6 of the way along [1, 1e6].
		const chartWidth = ctx.width - ctx.padding.left - ctx.padding.right;
		const ten = scene.labels.find((l) => l.text === "10");
		expect(ten?.x).toBeCloseTo(ctx.padding.left + chartWidth / 6);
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
		expect(alphas).toContain(0.4);
		const minor = scene.overlay.groups.find((g) => g.rgba[3] === 0.4);
		const major = scene.overlay.groups.find(
			(g, i) => i > 0 && g.topology === "LINES" && g.rgba[3] === 1,
		);
		expect(minor!.offset).toBeLessThan(major!.offset);
		const finite = Array.from(
			scene.overlay.packed.subarray(0, scene.overlay.packedLen),
		).every(Number.isFinite);
		expect(finite).toBe(true);
	});
});

/**
 * What the plot shows besides the series: axis ranges in, packed overlay
 * geometry (grid, spines, ticks) and the label list out. Runs in the render
 * worker, from a `SceneContext` that only changes with configuration, theme
 * and size, so a pan or zoom frame needs nothing but the ranges.
 */

import type { SeriesConfig, XAxisConfig } from "../services/persistence";
import { calcYAxisTicks } from "../utils/axisCalculations";
import { getAxisById } from "../utils/axisId";
import type { AxisScale } from "../utils/axisScale";
import {
	buildLabels,
	createLabelStringCache,
	type LabelStringCache,
} from "./buildLabels";
import { buildOverlay } from "./buildOverlay";
import { buildXAxisLayout } from "./buildXAxisLayout";
import type { XAxisLayout, XAxisMetrics, YAxisLayout } from "./chartTypes";
import type { OverlayState } from "./drawOverlay";
import { applyOverlayContext, updateOverlayAxes } from "./overlayAxes";
import type { OverlayXEntry, OverlayYEntry } from "./overlayAxes";
import type { RenderAxis, RenderLabel, RendererViewport } from "./rendererCore";

/** Everything but min/max of an x axis. */
export interface SceneXAxisMeta {
	id: string;
	name: string;
	showGrid: boolean;
	xMode: XAxisConfig["xMode"];
	scale?: AxisScale;
	/** xAxisColumn names of the active datasets on this axis (default title). */
	columnNames: string[];
	categoryLabels?: string[];
	categoryTicks?: number[];
}

/** Everything but min/max of a y axis. */
export interface SceneYAxisMeta {
	id: string;
	name: string;
	color: string;
	position: "left" | "right";
	showGrid: boolean;
	scale?: AxisScale;
	categoryLabels?: string[];
	/** Custom title, overriding the joined series names. */
	title?: string;
}

type SlimSeries = Pick<SeriesConfig, "name" | "yColumn" | "lineColor">;

export interface SceneContext extends RendererViewport {
	axisLayout: Record<string, { total: number; label: number }>;
	xAxesMetrics: XAxisMetrics[];
	leftOffsets: Record<string, number>;
	rightOffsets: Record<string, number>;
	axisColor: string;
	zeroLineColor: string;
	gridColor: string;
	plotBg: string;
	labelColor: string;
	secLabelBg: string;
	fontFamily: string;
	seriesByXAxisId: Record<string, SlimSeries[]>;
	seriesByYAxisId: Record<string, SlimSeries[]>;
	xAxesMeta: SceneXAxisMeta[];
	yAxesMeta: SceneYAxisMeta[];
}

interface LayoutCacheEntry<T> {
	key: string;
	layout: T;
}

export interface FrameSceneCaches {
	xLayout: Map<string, LayoutCacheEntry<XAxisLayout>>;
	yLayout: Map<string, LayoutCacheEntry<YAxisLayout>>;
	labelStrings: LabelStringCache;
	overlayScratch: {
		xAxes: OverlayXEntry[];
		yAxes: OverlayYEntry[];
		xAxesMetrics: XAxisMetrics[];
		axisLayout: Record<string, { total: number; label: number }>;
		leftOffsets: Record<string, number>;
		rightOffsets: Record<string, number>;
		axisColor: string;
		zeroLineColor: string;
		gridColor: string;
		plotBg: string;
		estVertexCount?: number;
	};
	overlay: OverlayState;
	/** The context the layouts were cached for. */
	ctx: SceneContext | null;
}

export const createFrameSceneCaches = (): FrameSceneCaches => ({
	xLayout: new Map(),
	yLayout: new Map(),
	labelStrings: createLabelStringCache(),
	overlayScratch: {
		xAxes: [],
		yAxes: [],
		xAxesMetrics: [],
		axisLayout: {},
		leftOffsets: {},
		rightOffsets: {},
		axisColor: "",
		zeroLineColor: "",
		gridColor: "",
		plotBg: "",
	},
	overlay: { packed: new Float32Array(2048), packedLen: 0, groups: [] },
	ctx: null,
});

export interface FrameScene {
	overlay: OverlayState;
	labels: RenderLabel[];
	xLayouts: XAxisLayout[];
	yLayouts: YAxisLayout[];
}

/** Range of an axis the frame does not mention. */
const NO_RANGE = { min: 0, max: 1 };

/** Overlay and labels for the given axis ranges. */
export function buildFrameScene(
	ctx: SceneContext,
	xAxes: readonly RenderAxis[],
	yAxes: readonly RenderAxis[],
	caches: FrameSceneCaches,
): FrameScene {
	if (caches.ctx !== ctx) {
		caches.xLayout.clear();
		caches.yLayout.clear();
		caches.ctx = ctx;
	}
	const { width, height, padding } = ctx;
	const chartWidth = width - padding.left - padding.right;
	const chartHeight = height - padding.top - padding.bottom;

	const xLayouts = ctx.xAxesMeta.map((meta) => {
		const { min, max } = getAxisById(xAxes, meta.id) ?? NO_RANGE;
		const key = `${min}|${max}`;
		const cached = caches.xLayout.get(meta.id);
		if (cached?.key === key) return cached.layout;
		const layout = buildXAxisLayout(
			{
				id: meta.id,
				name: meta.name,
				min,
				max,
				showGrid: meta.showGrid,
				xMode: meta.xMode,
				scale: meta.scale,
			},
			chartWidth,
			ctx.labelColor,
			meta.categoryLabels,
			meta.categoryTicks,
			meta.columnNames.map((c) => ({ xAxisColumn: c })),
		);
		caches.xLayout.set(meta.id, { key, layout });
		return layout;
	});

	const yLayouts = ctx.yAxesMeta.map((meta) => {
		const { min, max } = getAxisById(yAxes, meta.id) ?? NO_RANGE;
		const key = `${min}|${max}`;
		const cached = caches.yLayout.get(meta.id);
		if (cached?.key === key) return cached.layout;
		const { ticks, precision, actualStep, minorTicks } = calcYAxisTicks(
			min,
			max,
			chartHeight,
			meta.categoryLabels ? 1 : undefined,
			meta.categoryLabels?.length,
			meta.scale === "log",
		);
		const layout: YAxisLayout = {
			id: meta.id,
			name: meta.name,
			min,
			max,
			position: meta.position,
			color: meta.color,
			showGrid: meta.showGrid,
			scale: meta.scale,
			ticks,
			precision,
			actualStep,
			minorTicks,
			categoryLabels: meta.categoryLabels,
			title: meta.title,
		};
		caches.yLayout.set(meta.id, { key, layout });
		return layout;
	});

	const scratch = caches.overlayScratch;
	updateOverlayAxes(scratch, xLayouts, yLayouts);
	applyOverlayContext(scratch, {
		xAxesMetrics: ctx.xAxesMetrics,
		axisLayout: ctx.axisLayout,
		leftOffsets: ctx.leftOffsets,
		rightOffsets: ctx.rightOffsets,
		axisColor: ctx.axisColor,
		zeroLineColor: ctx.zeroLineColor,
		gridColor: ctx.gridColor,
		plotBg: ctx.plotBg,
	});
	buildOverlay(scratch, width, height, padding, ctx.dpr, caches.overlay);

	const labels = buildLabels(
		xLayouts,
		yLayouts,
		{
			width,
			height,
			padding,
			axisLayout: ctx.axisLayout,
			xAxesMetrics: ctx.xAxesMetrics,
			labelColor: ctx.labelColor,
			secLabelBg: ctx.secLabelBg,
			fontFamily: ctx.fontFamily,
			leftOffsets: ctx.leftOffsets,
			rightOffsets: ctx.rightOffsets,
			seriesByXAxisId: ctx.seriesByXAxisId as Record<string, SeriesConfig[]>,
			seriesByYAxisId: ctx.seriesByYAxisId as Record<string, SeriesConfig[]>,
		},
		caches.labelStrings,
	);

	return { overlay: caches.overlay, labels, xLayouts, yLayouts };
}

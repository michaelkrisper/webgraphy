/**
 * What the plot shows besides the series: axis ranges in, packed overlay
 * geometry (grid, spines, ticks) and the label list out. Runs in the render
 * worker, from a `SceneContext` that only changes with configuration, theme
 * and size, so a pan or zoom frame needs nothing but the ranges.
 */

/** @import { SeriesConfig, XAxisConfig } from "../services/persistence.js" */
import { calcYAxisTicks } from "../utils/axisCalculations.js";
import { getAxisById } from "../utils/axisId.js";
/** @import { AxisScale } from "../utils/axisScale.js" */
import { buildLabels, createLabelStringCache } from "./buildLabels.js";
/** @import { LabelStringCache } from "./buildLabels.js" */
import { buildOverlay } from "./buildOverlay.js";
import { buildXAxisLayout } from "./buildXAxisLayout.js";
/** @import { XAxisLayout, XAxisMetrics, YAxisLayout } from "./chartTypes.js" */
/** @import { OverlayState } from "./drawOverlay.js" */
import { applyOverlayContext, updateOverlayAxes } from "./overlayAxes.js";
/** @import { OverlayXEntry, OverlayYEntry } from "./overlayAxes.js" */
/**
 * @import {
 *   RenderAxis,
 *   RenderLabel,
 *   RendererViewport,
 * } from "./rendererCore.js"
 */

/**
 * Everything but min/max of an x axis.
 * @typedef {object} SceneXAxisMeta
 * @property {string} id
 * @property {string} name
 * @property {boolean} showGrid
 * @property {XAxisConfig["xMode"]} xMode
 * @property {AxisScale} [scale]
 * @property {string[]} columnNames xAxisColumn names of the active datasets on this axis (default title).
 * @property {string[]} [categoryLabels]
 * @property {number[]} [categoryTicks]
 */

/**
 * Everything but min/max of a y axis.
 * @typedef {object} SceneYAxisMeta
 * @property {string} id
 * @property {string} name
 * @property {string} color
 * @property {"left" | "right"} position
 * @property {boolean} showGrid
 * @property {AxisScale} [scale]
 * @property {string[]} [categoryLabels]
 * @property {string} [title] Custom title, overriding the joined series names.
 */

/**
 * @typedef {Pick<SeriesConfig, "name" | "yColumn" | "lineColor">} SlimSeries
 */

/**
 * @typedef {object} SceneContextOwn
 * @property {Record<string, { total: number; label: number }>} axisLayout
 * @property {XAxisMetrics[]} xAxesMetrics
 * @property {Record<string, number>} leftOffsets
 * @property {Record<string, number>} rightOffsets
 * @property {string} axisColor
 * @property {string} zeroLineColor
 * @property {string} gridColor
 * @property {string} plotBg
 * @property {string} labelColor
 * @property {string} secLabelBg
 * @property {string} fontFamily
 * @property {Record<string, SlimSeries[]>} seriesByXAxisId
 * @property {Record<string, SlimSeries[]>} seriesByYAxisId
 * @property {SceneXAxisMeta[]} xAxesMeta
 * @property {SceneYAxisMeta[]} yAxesMeta
 */

/** @typedef {RendererViewport & SceneContextOwn} SceneContext */

/**
 * @template T
 * @typedef {object} LayoutCacheEntry
 * @property {string} key
 * @property {T} layout
 */

/**
 * @typedef {object} FrameSceneCaches
 * @property {Map<string, LayoutCacheEntry<XAxisLayout>>} xLayout
 * @property {Map<string, LayoutCacheEntry<YAxisLayout>>} yLayout
 * @property {LabelStringCache} labelStrings
 * @property {{ xAxes: OverlayXEntry[]; yAxes: OverlayYEntry[]; xAxesMetrics: XAxisMetrics[]; axisLayout: Record<string, { total: number; label: number }>; leftOffsets: Record<string, number>; rightOffsets: Record<string, number>; axisColor: string; zeroLineColor: string; gridColor: string; plotBg: string; estVertexCount?: number }} overlayScratch
 * @property {OverlayState} overlay
 * @property {SceneContext | null} ctx The context the layouts were cached for.
 */

/** @returns {FrameSceneCaches} */
export const createFrameSceneCaches = () => ({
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

/**
 * @typedef {object} FrameScene
 * @property {OverlayState} overlay
 * @property {RenderLabel[]} labels
 * @property {XAxisLayout[]} xLayouts
 * @property {YAxisLayout[]} yLayouts
 */

/** Range of an axis the frame does not mention. */
const NO_RANGE = { min: 0, max: 1 };

/**
 * Overlay and labels for the given axis ranges.
 * @param {SceneContext} ctx
 * @param {readonly RenderAxis[]} xAxes
 * @param {readonly RenderAxis[]} yAxes
 * @param {FrameSceneCaches} caches
 * @returns {FrameScene}
 */
export function buildFrameScene(ctx, xAxes, yAxes, caches) {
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
		/** @type {YAxisLayout} */
		const layout = {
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
			seriesByXAxisId: /** @type {Record<string, SeriesConfig[]>} */ (
				ctx.seriesByXAxisId
			),
			seriesByYAxisId: /** @type {Record<string, SeriesConfig[]>} */ (
				ctx.seriesByYAxisId
			),
		},
		caches.labelStrings,
	);

	return { overlay: caches.overlay, labels, xLayouts, yLayouts };
}

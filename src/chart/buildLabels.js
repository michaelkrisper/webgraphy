/**
 * Builds the per-frame axis-label list for the WebGL renderer: tick labels,
 * secondary (date context) labels with their background/separator chrome,
 * and axis titles. Pure CPU-side math extracted from the former 2D-canvas
 * AxesLayer so it can be unit-tested and shipped to the render worker; text
 * measurement and rasterization happen renderer-side (labelAtlas.js).
 */

/** @import { SeriesConfig } from "../services/persistence.js" */
import { formatAxisLabel } from "../utils/axisCalculations.js";
import { axisFraction } from "../utils/axisScale.js";
import { findExact } from "../utils/binarySearch.js";
/** @import { SecondaryLabel } from "../utils/time.js" */
import { Y_TITLE_SEPARATOR, yAxisTitleParts } from "../utils/yAxisTitle.js";
/** @import { XAxisLayout, XAxisMetrics, YAxisLayout } from "./chartTypes.js" */
/** @import { RenderLabel } from "./rendererCore.js" */

/**
 * @typedef {object} LabelBuildContext
 * @property {number} width
 * @property {number} height
 * @property {{ top: number; right: number; bottom: number; left: number }} padding
 * @property {Record<string, { total: number; label: number }>} axisLayout
 * @property {XAxisMetrics[]} xAxesMetrics
 * @property {string} labelColor
 * @property {string} secLabelBg
 * @property {string} fontFamily
 * @property {Record<string, number>} leftOffsets
 * @property {Record<string, number>} rightOffsets
 * @property {Record<string, SeriesConfig[]>} seriesByXAxisId
 * @property {Record<string, SeriesConfig[]>} seriesByYAxisId
 */

/**
 * Formatted-label string cache: per-axis (id+precision) → tickValue → string.
 * Avoids per-frame toFixed/toExponential calls; entries for axes/precisions
 * not seen in a frame are evicted at its end.
 * @typedef {object} LabelStringCache
 * @property {Map<string, Map<number, string>>} byAxis
 * @property {Set<string>} used
 */

/** @returns {LabelStringCache} */
export const createLabelStringCache = () => ({
	byAxis: new Map(),
	used: new Set(),
});

/**
 * @param {LabelStringCache} cache
 * @param {string} axisKey
 * @param {number} precision
 * @param {number} value
 * @returns {string}
 */
function getCachedLabel(cache, axisKey, precision, value) {
	const mapKey = `${axisKey}|${precision}`;
	cache.used.add(mapKey);
	let m = cache.byAxis.get(mapKey);
	if (!m) {
		m = new Map();
		cache.byAxis.set(mapKey, m);
	}
	let s = m.get(value);
	if (s === undefined) {
		s = formatAxisLabel(value, precision);
		if (m.size > 4096) m.clear();
		m.set(value, s);
	}
	return s;
}

/**
 * @param {RenderLabel[]} out
 * @param {XAxisLayout} axis
 * @param {XAxisMetrics | undefined} metrics
 * @param {LabelBuildContext} ctx
 * @param {LabelStringCache} cache
 * @returns {void}
 */
function buildXAxisLabels(out, axis, metrics, ctx, cache) {
	if (!metrics) return;
	const { height, width, padding, fontFamily, labelColor } = ctx;
	const chartWidth = width - padding.left - padding.right;
	const baseY = height - padding.bottom + metrics.cumulativeOffset;
	const lblColor = axis.color || labelColor;

	// Primary tick labels
	const primaryFont = `9px ${fontFamily}`;
	const primaryY = baseY + metrics.labelBottom;
	const xLog = axis.scale === "log";
	axis.ticks.result.forEach((t) => {
		const timestamp = typeof t === "number" ? t : t.timestamp;
		const normX = axisFraction(timestamp, axis.min, axis.max, xLog);
		if (!(normX >= 0 && normX <= 1)) return;
		const x = padding.left + normX * chartWidth;
		/** @type {string} */
		let label;
		if (axis.categoryLabels) {
			const v = typeof t === "number" ? t : t.timestamp;
			const idx = axis.categoryTicks
				? findExact(axis.categoryTicks, v)
				: Math.round(v);
			const name = idx >= 0 ? axis.categoryLabels[idx] : undefined;
			if (name === undefined) return;
			label = name;
		} else {
			label =
				typeof t === "number"
					? getCachedLabel(cache, `x:${axis.id}`, axis.ticks.precision ?? 0, t)
					: t.label;
		}
		out.push({
			text: label,
			color: lblColor,
			font: primaryFont,
			x,
			y: primaryY,
			align: "center",
			baseline: "alphabetic",
		});
	});

	// Secondary labels (date context row): background quad + separator stroke
	// are emitted as label chrome — their width depends on the rendered text.
	// The row shares one cull group so the renderer drops labels that would
	// overlap once measured; the period already in progress at the left edge
	// is pinned there and emitted last, so it yields to any real boundary.
	if (axis.ticks.secondaryLabels) {
		const secFont = `bold 10px ${fontFamily}`;
		const secList = axis.ticks.secondaryLabels;
		const textY = baseY + metrics.secLabelBottom - 2;
		const cullGroup = `sec:${axis.id}`;
		/** @type {RenderLabel | undefined} */
		let pinned;
		secList.forEach(
			(/** @type {SecondaryLabel} */ sl, /** @type {number} */ i) => {
				const nextSl = secList[i + 1];
				const normX = (sl.timestamp - axis.min) / (axis.max - axis.min);
				const nextNormX = nextSl
					? (nextSl.timestamp - axis.min) / (axis.max - axis.min)
					: 1.5;

				const currentX = padding.left + normX * chartWidth;
				const nextX = padding.left + nextNormX * chartWidth;
				if (currentX > width - padding.right || nextX < padding.left) return;

				/** @type {RenderLabel} */
				const label = {
					text: sl.label,
					color: lblColor,
					font: secFont,
					x: Math.max(currentX + 5, padding.left + 5),
					y: textY,
					align: "left",
					baseline: "alphabetic",
					bg: ctx.secLabelBg,
					tick:
						currentX > padding.left ? { x: currentX, color: lblColor } : undefined,
					cullGroup,
				};
				if (currentX < padding.left) pinned = label;
				else out.push(label);
			},
		);
		if (pinned) out.push(pinned);
	}

	// Axis title
	const axisSeries = ctx.seriesByXAxisId[axis.id] || [];
	const uniqueColors = new Set(axisSeries.map((s) => s.lineColor));
	const titleColor =
		uniqueColors.size === 1 ? (axisSeries[0].lineColor ?? labelColor) : lblColor;
	out.push({
		text: axis.title,
		color: titleColor,
		font: `bold 12px ${fontFamily}`,
		x: padding.left + chartWidth / 2,
		y: baseY + metrics.titleBottom,
		align: "center",
		baseline: "alphabetic",
	});
}

/**
 * @param {RenderLabel[]} out
 * @param {YAxisLayout} axis
 * @param {LabelBuildContext} ctx
 * @param {LabelStringCache} cache
 * @returns {void}
 */
function buildYAxisLabels(out, axis, ctx, cache) {
	const { width, height, padding, fontFamily, labelColor } = ctx;
	const chartHeight = height - padding.top - padding.bottom;
	const isLeft = axis.position === "left";
	const metrics = ctx.axisLayout[axis.id] || { total: 40, label: 30 };

	const xPos = isLeft
		? padding.left - (ctx.leftOffsets[axis.id] ?? 0) - metrics.total
		: width - padding.right + (ctx.rightOffsets[axis.id] ?? 0);

	const spineX = isLeft ? xPos + metrics.total : xPos;
	const labelX = isLeft ? spineX - 7 : spineX + 7;
	const titleX = isLeft ? xPos + 7.5 : xPos + metrics.total - 7.5;

	const tickFont = `9px ${fontFamily}`;
	const yLog = axis.scale === "log";
	axis.ticks.forEach((t) => {
		const normY = axisFraction(t, axis.min, axis.max, yLog);
		if (!(normY >= 0 && normY <= 1)) return;
		const y = padding.top + (1 - normY) * chartHeight;
		/** @type {string} */
		let label;
		if (axis.categoryLabels) {
			const idx = Math.round(t);
			const name = axis.categoryLabels[idx];
			if (name === undefined) return;
			label = name;
		} else {
			label = getCachedLabel(cache, `y:${axis.id}`, axis.precision, t);
		}
		out.push({
			text: label,
			color: labelColor,
			font: tickFont,
			x: labelX,
			y,
			align: isLeft ? "right" : "left",
			baseline: "middle",
		});
	});

	// Axis title: one composite multi-color label, rotated ±90° around its
	// center on the axis gutter.
	const axisSeries = ctx.seriesByYAxisId[axis.id] || [];
	if (axisSeries.length > 0) {
		/** @type {{ text: string; color: string }[]} */
		const segments = [];
		yAxisTitleParts(axis.title, axisSeries, labelColor).forEach((part, i) => {
			if (i > 0) segments.push({ text: Y_TITLE_SEPARATOR, color: labelColor });
			segments.push(part);
		});
		out.push({
			text: "",
			color: labelColor,
			font: `bold 12px ${fontFamily}`,
			x: titleX,
			y: padding.top + chartHeight / 2,
			align: "center",
			baseline: "middle",
			rot: isLeft ? -1 : 1,
			segments,
		});
	}
}

/**
 * @param {XAxisLayout[]} xAxes
 * @param {YAxisLayout[]} yAxes
 * @param {LabelBuildContext} ctx
 * @param {LabelStringCache} cache
 * @returns {RenderLabel[]}
 */
export function buildLabels(xAxes, yAxes, ctx, cache) {
	/** @type {RenderLabel[]} */
	const out = [];
	cache.used.clear();
	xAxes.forEach((axis, i) =>
		buildXAxisLabels(out, axis, ctx.xAxesMetrics[i], ctx, cache),
	);
	yAxes.forEach((axis) => buildYAxisLabels(out, axis, ctx, cache));
	// Evict string caches for axes/precisions not seen this frame.
	cache.byAxis.forEach((_, key) => {
		if (!cache.used.has(key)) cache.byAxis.delete(key);
	});
	return out;
}

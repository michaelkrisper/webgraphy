/*
 * The plot as an SVG: the scene the screen shows, with a title and a legend if
 * asked for. PNGs are made from it, too.
 */

import { chartLayout, sceneContext } from "../chart/chartLayout.js";
import { findRuns, isSorted, visibleRuns } from "../chart/runs.js";
import { buildScene } from "../chart/scene.js";
import { getAxisById } from "../utils/axisId.js";
import { axisFraction, isLogAxis, toScale } from "../utils/axisScale.js";
import { getColumnIndex } from "../utils/columns.js";
import { decimate } from "../utils/decimation.js";
import { escapeHTML } from "../utils/dom.js";
import { dashScale, legendLineWidth, lineWidthOf } from "../utils/lineWidth.js";
import { LEGEND, layoutDecorations, TITLE } from "./exportLayout.js";

/** @import { Label, MeasureText, Shape } from "../chart/scene.js" */
/** @import { Theme } from "../themes.js" */
/** @import { DecorationLayout } from "./exportLayout.js" */
/** @import { LegendPosition } from "./exportOptions.js" */
/** @import { Dataset, SeriesConfig, XAxisConfig, YAxisConfig } from "./persistence.js" */

/**
 * @typedef {object} PlotSnapshot
 * @property {Dataset[]} datasets
 * @property {SeriesConfig[]} series
 * @property {XAxisConfig[]} xAxes
 * @property {YAxisConfig[]} yAxes
 */

/**
 * @typedef {object} SvgImage
 * @property {number} width in CSS px
 * @property {number} height
 * @property {string} [title] above the plot, unless blank
 * @property {LegendPosition | null} [legend] where it goes, if anywhere
 * @property {boolean} [transparent]
 * @property {{ widthMm: number, heightMm: number }} [physical] printed size
 */

/** An image is read on paper and from afar, so its text is bigger. */
const ENLARGED = 4 / 3;

/** @param {number} v */
const num = (v) => Math.round(v * 100) / 100;

/** @param {Shape} shape */
function drawShape({ filled, color, opacity, width, points }) {
	const corners = filled ? 3 : 2;
	let path = "";
	for (let i = 0; i < points.length; i += 2) {
		const corner = (i / 2) % corners;
		path += `${corner ? "L" : "M"}${num(points[i] * ENLARGED)} ${num(points[i + 1] * ENLARGED)}`;
		if (filled && corner === 2) path += "Z";
	}
	const paint = filled
		? `fill="${escapeHTML(color)}"`
		: `stroke="${escapeHTML(color)}" stroke-width="${width}" stroke-opacity="${opacity}" shape-rendering="crispEdges"`;
	return path && `<path d="${path}" ${paint}/>`;
}

const ANCHORS = { left: "start", center: "middle", right: "end" };

/** @param {Label} label */
function drawLabel({ parts, size, bold, x, y, align, baseline, turn }) {
	const at = `${num(x * ENLARGED)} ${num(y * ENLARGED)}`;
	const px = num(size * ENLARGED);
	// From the middle of the text to its baseline.
	const down = baseline === "middle" ? num(px * 0.35) : 0;
	const text = parts
		.map(
			(part) =>
				`<tspan fill="${escapeHTML(part.color)}">${escapeHTML(part.text)}</tspan>`,
		)
		.join("");
	return `<text transform="translate(${at})${turn ? ` rotate(${turn * 90})` : ""}" y="${down}" text-anchor="${ANCHORS[align]}" font-size="${px}"${bold ? ' font-weight="bold"' : ""}>${text}</text>`;
}

/**
 * Markers of one style and colour.
 * @param {SeriesConfig["pointStyle"]} style
 * @param {string} color
 * @param {[x: number, y: number][]} places
 * @param {string} [outline]
 */
function drawMarkers(style, color, places, outline = "") {
	const isCross = style === "cross";
	const markers = places.map(([x, y]) =>
		style === "circle"
			? `<circle cx="${x}" cy="${y}" r="2.5"/>`
			: `<path d="M${num(x - 2.5)} ${num(y - 2.5)}${isCross ? "l5 5m-5 0l5 -5" : "h5v5h-5Z"}"/>`,
	);
	const paint = isCross
		? `fill="none" stroke="${escapeHTML(color)}" stroke-width="1.5"`
		: `fill="${escapeHTML(color)}" ${outline}`;
	return `<g ${paint}>${markers.join("")}</g>`;
}

/** Lengths of dash and gap at the normal line width. */
const DASHES = { dashed: [8, 6], dotted: [2, 4] };

/**
 * @param {SeriesConfig} s
 * @param {PlotSnapshot} plot
 * @param {{ x: number, y: number, width: number, height: number }} area
 */
function drawSeries(s, { datasets, xAxes, yAxes }, area) {
	const ds = datasets.find((d) => d.id === s.sourceId);
	const xAxis = ds && getAxisById(xAxes, ds.xAxisId);
	const yAxis = getAxisById(yAxes, s.yAxisId);
	const xColumn = ds?.data[getColumnIndex(ds, ds.xAxisColumn)];
	const yColumn = ds?.data[getColumnIndex(ds, s.yColumn)];
	if (!xAxis || !yAxis || !xColumn || !yColumn) return "";

	const { min, max } = xAxis;
	const xLog = isLogAxis(xAxis);
	const yLog = isLogAxis(yAxis);
	const xRef = xColumn.refPoint;
	const runs = findRuns(xColumn.data, yColumn.data);
	let samples = {
		x: xColumn.data,
		y: yColumn.data,
		runs: visibleRuns(runs, xColumn.data, xRef, min, max),
	};
	const count = samples.runs.reduce((sum, n, i) => sum + (i % 2 ? n : 0), 0);
	if (count > 4 * area.width && isSorted(samples.x)) {
		const bucket = (toScale(max, xLog) - toScale(min, xLog)) / area.width;
		const { x, y } = samples;
		samples = decimate(x, y, runs, xRef, min, max, bucket, xLog);
	}

	let path = "";
	/** @type {[number, number][]} */
	const places = [];
	for (let r = 0; r < samples.runs.length; r += 2) {
		let pen = "M";
		const end = samples.runs[r] + samples.runs[r + 1];
		for (let i = samples.runs[r]; i < end; i++) {
			const across = axisFraction(samples.x[i] + xRef, min, max, xLog);
			const value = samples.y[i] + yColumn.refPoint;
			const up = axisFraction(value, yAxis.min, yAxis.max, yLog);
			// What has no logarithm leaves a gap.
			if (!Number.isFinite(across) || !Number.isFinite(up)) {
				pen = "M";
				continue;
			}
			const x = num(area.x + across * area.width);
			const y = num(area.y + (1 - up) * area.height);
			path += `${pen}${x} ${y}`;
			pen = "L";
			places.push([x, y]);
		}
	}

	let svg = "";
	if (s.lineStyle !== "none") {
		const width = lineWidthOf(s);
		const dashes = s.lineStyle === "solid" ? [] : DASHES[s.lineStyle];
		const pattern = dashes.map((length) => length * dashScale(width));
		svg += `<path d="${path}" fill="none" stroke="${escapeHTML(s.lineColor)}" stroke-width="${width}" stroke-linejoin="round"${pattern.length ? ` stroke-dasharray="${pattern}"` : ""}/>`;
	}
	if (s.pointStyle !== "none")
		svg += drawMarkers(s.pointStyle, s.pointColor, places);
	return svg;
}

const LEGEND_DASHES = { solid: "", dashed: "6,4", dotted: "2,3" };

/**
 * Looks like the legend on screen.
 * @param {NonNullable<DecorationLayout["legend"]>} legend
 * @param {Theme} theme
 */
function drawLegend({ box, block }, theme) {
	const { x, y, width, height } = box;
	let svg = `<g><rect x="${x}" y="${y}" width="${width}" height="${height}" fill="${escapeHTML(theme.tooltipBg)}" stroke="${escapeHTML(theme.tooltipBorder)}"/>`;
	block.items.forEach(({ entry, label }, i) => {
		const byRow = block.flow === "row";
		const column = byRow ? i % block.columns : Math.floor(i / block.rows);
		const row = byRow ? Math.floor(i / block.columns) : i % block.rows;
		const left = x + column * block.columnWidth + LEGEND.padX;
		const right = left + LEGEND.swatchWidth;
		const middle = y + LEGEND.padY + (row + 0.5) * LEGEND.rowHeight;
		if (entry.lineStyle !== "none")
			svg += `<line x1="${left}" y1="${middle}" x2="${right}" y2="${middle}" stroke="${escapeHTML(entry.lineColor)}" stroke-width="${legendLineWidth(entry)}" stroke-dasharray="${LEGEND_DASHES[entry.lineStyle]}"/>`;
		if (entry.pointStyle !== "none")
			svg += drawMarkers(
				entry.pointStyle,
				entry.pointColor,
				[[(left + right) / 2, middle]],
				'stroke="white" stroke-width="0.75" paint-order="stroke"',
			);
		svg += `<text x="${right + LEGEND.swatchGap}" y="${middle + 4}" font-size="${LEGEND.fontPx}" fill="${escapeHTML(theme.tooltipColor)}">${escapeHTML(label)}</text>`;
	});
	return `${svg}</g>`;
}

/**
 * @param {PlotSnapshot} plot
 * @param {SvgImage} image
 * @param {Theme} theme
 * @param {MeasureText} measure in the font of the theme
 * @param {string} [fontFaceCss] fonts to embed, see exportFonts.js
 */
export function exportToSVG(plot, image, theme, measure, fontFaceCss) {
	const { datasets, series, xAxes, yAxes } = plot;
	const { width, height, physical, transparent } = image;

	/** The plot, less some room at the top and right. */
	const layoutWithout = (top = 0, right = 0) =>
		chartLayout(
			series,
			datasets,
			xAxes,
			yAxes,
			(width - right) / ENLARGED,
			(height - top) / ENLARGED,
		);
	const { padding, rightAxes, yStrips } = layoutWithout();
	const { reserve, title, legend } = layoutDecorations({
		width,
		height,
		padding: {
			top: padding.top * ENLARGED,
			right: padding.right * ENLARGED,
			bottom: padding.bottom * ENLARGED,
			left: padding.left * ENLARGED,
		},
		rightAxesWidth:
			ENLARGED * rightAxes.reduce((sum, { id }) => sum + yStrips[id].width, 0),
		title: image.title,
		series: image.legend ? series : [],
		legendPosition: image.legend ?? null,
		measure,
	});
	const layout = layoutWithout(reserve.top, reserve.right);
	const { shapes, labels } = buildScene(
		sceneContext(layout, series, theme),
		xAxes,
		yAxes,
		measure,
	);
	const area = {
		x: num(layout.padding.left * ENLARGED),
		y: num(layout.padding.top * ENLARGED),
		width: num(layout.chartWidth * ENLARGED),
		height: num(layout.chartHeight * ENLARGED),
	};

	const background = escapeHTML(theme.plotBg);
	const size = physical
		? `width="${num(physical.widthMm)}mm" height="${num(physical.heightMm)}mm"`
		: `width="${width}" height="${height}"`;
	return [
		`<svg ${size} viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg" style="font-family: ${escapeHTML(theme.fontFamily)};${transparent ? "" : ` background: ${background};`}">`,
		fontFaceCss && `<defs><style>${fontFaceCss}</style></defs>`,
		!transparent && `<rect width="100%" height="100%" fill="${background}"/>`,
		`<g transform="translate(0 ${reserve.top})">`,
		...shapes.map(drawShape),
		// Cuts off what lies beyond the plot.
		`<svg x="${area.x}" y="${area.y}" width="${area.width}" height="${area.height}" viewBox="${area.x} ${area.y} ${area.width} ${area.height}">`,
		...series.filter((s) => !s.hidden).map((s) => drawSeries(s, plot, area)),
		"</svg>",
		...labels.map(drawLabel),
		"</g>",
		legend && drawLegend(legend, theme),
		title &&
			`<text x="${num(title.box.x + title.box.width / 2)}" y="${title.box.y + TITLE.fontPx}" text-anchor="middle" font-size="${TITLE.fontPx}" font-weight="bold" fill="${escapeHTML(theme.tooltipColor)}">${escapeHTML(title.text)}</text>`,
		"</svg>",
	]
		.filter(Boolean)
		.join("");
}

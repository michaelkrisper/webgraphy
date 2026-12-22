// One popover for a series' colour, line style, points and line width.
// Hovering a choice previews it on the chart, clicking applies it.

import { graphStore } from "../store/graphStore.js";
import {
	DEFAULT_LINE_WIDTH,
	dashScale,
	lineWidthOf,
	lineWidthUpdate,
} from "../utils/lineWidth.js";
import { colorPicker } from "./colorPicker.js";
import { el, svg } from "./dom.js";
import { closePopover, OPENS_POPOVER, togglePopover } from "./popover.js";
import { view, watch } from "./view.js";

/** @import { SeriesConfig } from "../services/persistence.js" */
/** @typedef {SeriesConfig["lineStyle"]} LineStyle */
/** @typedef {SeriesConfig["pointStyle"]} PointStyle */

/** @type {readonly (readonly [LineStyle, string])[]} */
const LINES = [
	["solid", "Solid line"],
	["dashed", "Dashed line"],
	["dotted", "Dotted line"],
	["none", "No line"],
];
/** @type {readonly (readonly [PointStyle, string])[]} */
const POINTS = [
	["circle", "circles"],
	["square", "squares"],
	["cross", "crosses"],
	["none", "no points"],
];
const WIDTHS = [1, 1.5, 2, 3, 4];

/** @param {LineStyle} line @param {PointStyle} point */
const styleName = (line, point) =>
	`${LINES.find(([id]) => id === line)?.[1]}, ${POINTS.find(([id]) => id === point)?.[1]}`;

/** @param {PointStyle} point @param {number} x */
function marker(point, x) {
	if (point === "circle")
		return svg("circle", { cx: x, cy: 8, r: 3, fill: "currentColor" });
	if (point === "square") {
		return svg("rect", {
			x: x - 2.75,
			y: 5.25,
			width: 5.5,
			height: 5.5,
			fill: "currentColor",
		});
	}
	return (
		point === "cross" &&
		svg("path", {
			d: `M${x - 3} 5l6 6m0-6l-6 6`,
			stroke: "currentColor",
			"stroke-width": 1.5,
		})
	);
}

/**
 * A short run of the series as the chart draws it.
 * @param {LineStyle} line
 * @param {PointStyle} point
 * @param {number} width
 * @param {boolean} [wide]
 */
function swatch(line, point, width, wide = false) {
	const w = wide ? 32 : 20;
	const unit = dashScale(width);
	const dashes = {
		dashed: `${4 * unit},${3 * unit}`,
		dotted: `0,${2.5 * unit}`,
		solid: null,
	};
	return svg(
		"svg",
		{
			width: w,
			height: 16,
			viewBox: `0 0 ${w} 16`,
			class: "ssp-swatch",
			"aria-hidden": true,
		},
		line !== "none" &&
			svg("line", {
				x1: 1,
				y1: 8,
				x2: w - 1,
				y2: 8,
				stroke: "currentColor",
				"stroke-width": width,
				"stroke-dasharray": dashes[line],
				"stroke-linecap": line === "dotted" ? "round" : "butt",
			}),
		line === "none" &&
			point === "none" &&
			svg("line", {
				x1: w / 2 - 5,
				y1: 3,
				x2: w / 2 + 5,
				y2: 13,
				stroke: "var(--danger)",
				"stroke-width": 1.5,
			}),
		(wide ? [10, 22] : [10]).map((x) => marker(point, x)),
	);
}

/** @param {string} id */
const seriesById = (id) =>
	graphStore.getState().series.find((s) => s.id === id);

/**
 * Shows a style on the chart without setting it; null ends that.
 * @param {string} seriesId
 * @param {{ color?: string, lineStyle?: LineStyle, pointStyle?: PointStyle, lineWidth?: number } | null} preview
 */
function previewStyle(seriesId, preview) {
	const { setPreviewColor, setPreviewStyle } = graphStore.getState();
	const { color, ...style } = preview ?? {};
	setPreviewColor(color ? { seriesId, color } : null);
	setPreviewStyle(preview && !color ? { seriesId, ...style } : null);
}

/**
 * @param {HTMLElement} source
 * @param {string} seriesId
 */
function toggleStylePopover(source, seriesId) {
	/** @type {string | null} */
	let hovered = null;

	/** @param {Partial<SeriesConfig>} change */
	const update = (change) => {
		graphStore.getState().updateSeries(seriesId, change);
	};
	/** @param {string} color */
	const setColor = (color) => update({ lineColor: color, pointColor: color });
	/** @param {Partial<SeriesConfig>} change */
	const choose = (change) => {
		update(change);
		closePopover();
	};

	/** Hovering shows it, leaving ends that.
	 * @param {Parameters<typeof previewStyle>[1]} style */
	const previews = (style) => ({
		onmouseenter: () => previewStyle(seriesId, style),
		onmouseleave: () => previewStyle(seriesId, null),
	});

	const { node, refresh } = view(() => {
		const series = seriesById(seriesId);
		if (!series) return el("div");
		const { lineColor: color, lineStyle, pointStyle } = series;
		const width = lineWidthOf(series);
		const hasLine = lineStyle !== "none";
		return el(
			"div",
			{ class: "ssp" },
			colorPicker(color, hovered, {
				pick: (picked) => {
					setColor(picked);
					closePopover();
				},
				edit: setColor,
				preview: (next) => {
					hovered = next;
					previewStyle(seriesId, next === null ? null : { color: next });
					refresh();
				},
			}),
			el(
				"div",
				{ class: "ssp-styles", style: { color: hovered ?? color } },
				el(
					"div",
					{
						role: "group",
						"aria-label": "Line and point style",
						class: "ssp-grid",
					},
					LINES.flatMap(([line]) =>
						POINTS.map(([point]) =>
							el(
								"button",
								{
									type: "button",
									class: "ssp-cell",
									title: styleName(line, point),
									"aria-label": styleName(line, point),
									"aria-pressed": line === lineStyle && point === pointStyle,
									"aria-description":
										line === "none" && point === "none"
											? "Draws neither line nor points, so the series disappears from the chart"
											: "Draws this series this way; hovering previews it",
									onclick: () => choose({ lineStyle: line, pointStyle: point }),
									...previews({ lineStyle: line, pointStyle: point }),
								},
								swatch(line, point, Math.min(width, 2), true),
							),
						),
					),
				),
				el(
					"div",
					{ role: "group", "aria-label": "Line width", class: "ssp-widths" },
					WIDTHS.map((w) =>
						el(
							"button",
							{
								type: "button",
								class: "ssp-width",
								disabled: !hasLine,
								title: hasLine ? `${w} px` : "Only lines have a width",
								"aria-label": `${w} px`,
								"aria-pressed": hasLine && w === width,
								"aria-description": hasLine
									? "Draws this series' line this wide; hovering previews it"
									: "Only lines have a width; choose a line style first",
								onclick: () => choose(lineWidthUpdate(w)),
								...previews({ lineWidth: w }),
							},
							swatch(lineStyle, pointStyle, w, true),
							el("span", { class: "ssp-width-label" }, w),
						),
					),
				),
			),
		);
	});
	// Edited colours and undo show while it is open.
	const stop = watch(graphStore, () => [seriesById(seriesId)], refresh);
	togglePopover(source, "Series style", node, {
		class: "ssp-popover",
		onClose: () => {
			stop();
			previewStyle(seriesId, null);
		},
	});
}

/**
 * The button in the series list, showing the style it changes.
 * @param {SeriesConfig} series
 */
export function styleButton(series) {
	const { lineStyle, pointStyle, lineColor: color } = series;
	const width = lineWidthOf(series);
	const unusual = lineStyle !== "none" && width !== DEFAULT_LINE_WIDTH;
	const summary =
		styleName(lineStyle, pointStyle) + (unusual ? `, ${width} px` : "");
	return el(
		"button",
		{
			type: "button",
			class: "sc-btn",
			title: `Style: ${summary}`,
			"aria-label": "Series Style",
			"aria-description": `Currently ${color}, ${summary}. Opens the colors, line and point styles and line widths for ${series.name || series.yColumn}`,
			...OPENS_POPOVER,
			style: { color },
			onclick: (/** @type {MouseEvent} */ event) =>
				toggleStylePopover(
					/** @type {HTMLElement} */ (event.currentTarget),
					series.id,
				),
		},
		swatch(lineStyle, pointStyle, Math.min(width, 3)),
	);
}

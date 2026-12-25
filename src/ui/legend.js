// The key to the series on the plot. It can be dragged out of the way.

import { graphStore } from "../store/graphStore.js";
import { legendLineWidth } from "../utils/lineWidth.js";
import { el, part, svg } from "./dom.js";
import { plotLayout, plotSize } from "./plot.js";
import { view, watch } from "./view.js";

/** @import { SeriesConfig } from "../services/persistence.js" */
/** @import { Child } from "./dom.js" */

const EDGE_PX = 10;
/** @type {Record<string, string>} */
const DASHES = { dashed: "6,4", dotted: "2,3" };

/** Where the user has put it. @type {{ left: number, top: number } | null} */
let place = null;

/** @param {SeriesConfig} series @returns {Child} */
function marker({ pointStyle, pointColor }) {
	const filled = {
		fill: pointColor,
		stroke: "white",
		"stroke-width": 0.75,
		"paint-order": "stroke fill",
	};
	if (pointStyle === "circle")
		return svg("circle", { cx: 10, cy: 5, r: 2.5, ...filled });
	if (pointStyle === "square")
		return svg("rect", { x: 7.5, y: 2.5, width: 5, height: 5, ...filled });
	return (
		pointStyle === "cross" &&
		svg("path", {
			d: "M7.5 2.5 L12.5 7.5 M12.5 2.5 L7.5 7.5",
			stroke: pointColor,
			"stroke-width": 1.5,
		})
	);
}

/** @param {SeriesConfig} series */
function entry(series) {
	const { id, name, hidden, lineStyle, lineColor } = series;
	const { updateSeriesVisibility, setHighlightedSeries } = graphStore.getState();
	return el(
		"button",
		{
			type: "button",
			class: "legend-item",
			title: name,
			"data-hidden": !!hidden,
			"aria-label": `Toggle visibility for ${name}`,
			"aria-description": hidden
				? "Hidden; draws the series on the chart again"
				: "Shown; takes the series off the chart until toggled back",
			onclick: () => updateSeriesVisibility(id, !hidden),
			onpointerenter: () => setHighlightedSeries(id),
			onpointerleave: () => setHighlightedSeries(null),
		},
		svg(
			"svg",
			{
				width: 20,
				height: 10,
				class: "legend-line-icon",
				"aria-hidden": "true",
			},
			lineStyle !== "none" &&
				svg("line", {
					x1: 0,
					y1: 5,
					x2: 20,
					y2: 5,
					stroke: lineColor,
					"stroke-width": legendLineWidth(series),
					"stroke-dasharray": DASHES[lineStyle],
				}),
			marker(series),
		),
		el("span", { class: "legend-label" }, name),
	);
}

/** @param {PointerEvent} press */
function startDrag(press) {
	const { target, clientX, clientY } = press;
	if (press.button !== 0 || /** @type {Element} */ (target).closest("button"))
		return;
	press.preventDefault();
	const { offsetLeft, offsetTop } = node;
	const over = new AbortController();
	const { signal } = over;
	window.addEventListener(
		"pointermove",
		(event) => {
			place = {
				left: Math.max(0, offsetLeft + event.clientX - clientX),
				top: Math.max(0, offsetTop + event.clientY - clientY),
			};
			refresh();
		},
		{ signal },
	);
	window.addEventListener("pointerup", () => over.abort(), { signal });
	window.addEventListener("pointercancel", () => over.abort(), { signal });
}

const { node, refresh } = view(() => {
	const { series, legendVisible } = graphStore.getState();
	const drawn = series.filter(
		(s) => s.lineStyle !== "none" || s.pointStyle !== "none",
	);
	const { padding } = plotLayout();
	return el(
		"section",
		{
			class: "legend-container",
			"aria-label": "Chart Legend",
			hidden: !legendVisible || drawn.length === 0,
			style: place
				? { left: `${place.left}px`, top: `${place.top}px` }
				: {
						right: `${padding.right + EDGE_PX}px`,
						top: `${padding.top + EDGE_PX}px`,
					},
			onpointerdown: startDrag,
		},
		drawn.map((s) => part(s.id, [s], () => entry(s))),
	);
});
watch(graphStore, (s) => [s.series, s.legendVisible, plotLayout()], refresh);
watch(plotSize, () => [plotLayout()], refresh);

export const legend = node;

// What the plot area shows while there is no data.

import { graphStore } from "../store/graphStore.js";
import { el, svg } from "./dom.js";
import { openFiles } from "./imports.js";
import { plotLayout, plotSize } from "./plot.js";
import { view, watch } from "./view.js";

/** Vertical position of the waves, from the middle, as a share of the height. */
const WAVES = /** @type {const} */ ([
	[0, "var(--accent)"],
	[0.15, "var(--grid-color)"],
	[-0.15, "var(--text-muted-color)"],
]);

/** @param {number} width @param {number} height */
function background(width, height) {
	let grid = "";
	for (let i = 0; i <= 10; i++) grid += `M${(i / 10) * width} 0V${height}`;
	for (let i = 0; i <= 6; i++) grid += `M0 ${(i / 6) * height}H${width}`;
	return svg(
		"svg",
		{ viewBox: `0 0 ${width} ${height}`, "aria-hidden": "true" },
		svg("path", { d: grid }),
		svg("path", {
			d: `M0 0V${height}H${width}`,
			"stroke-width": 2,
			style: { stroke: "var(--axis-color)" },
		}),
		WAVES.map(([offset, stroke], i) => {
			let d = "";
			for (let x = 0; x <= width; x += 4) {
				const y =
					height * (0.5 + offset) +
					Math.sin(x * 0.005 + i * 2) * (80 + i * 20) +
					Math.sin(x * 0.005 + i * 12.34) * 10;
				d += `${d ? "L" : "M"}${x} ${y.toFixed(1)}`;
			}
			return svg("path", { d, "stroke-width": 2, style: { stroke } });
		}),
	);
}

const { node, refresh } = view(() => {
	const { padding, chartWidth, chartHeight } = plotLayout();
	const empty = graphStore.getState().datasets.length === 0;
	return el(
		"div",
		{
			class: "empty-state",
			hidden: !empty,
			style: {
				left: `${padding.left}px`,
				top: `${padding.top}px`,
				width: `${chartWidth}px`,
				height: `${chartHeight}px`,
			},
		},
		empty && [
			background(chartWidth, chartHeight),
			el(
				"div",
				{ class: "empty-state-card" },
				el(
					"div",
					{ class: "empty-state-name" },
					el("img", { src: "./favicon.svg", alt: "" }),
					el("h2", null, "WEBGRAPHY"),
				),
				el("p", { class: "empty-state-claim" }, "Visualize and explore your data"),
				el(
					"div",
					{ class: "empty-state-actions" },
					el(
						"button",
						{
							type: "button",
							"aria-description":
								"Opens a CSV, JSON or Excel file, or a saved session",
							onclick: openFiles,
						},
						"Import file…",
					),
					el(
						"button",
						{
							type: "button",
							"aria-description": "Loads a sample dataset with series to explore",
							onclick: () => void graphStore.getState().loadDemoData(),
						},
						"Load demo data",
					),
				),
				el("p", null, "or drop a file anywhere"),
			),
		],
	);
});
watch(graphStore, (s) => [s.datasets.length === 0], refresh);
watch(
	plotSize,
	() => [plotLayout()],
	() => {
		if (!node.hidden) refresh();
	},
);

export { node as emptyState };

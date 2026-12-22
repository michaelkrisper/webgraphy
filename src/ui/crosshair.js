// The line that follows the pointer, with the values nearest to it.

import {
	copySnap,
	drawCanvas,
	shouldCopyTooltip,
} from "../chart/crosshair/index.js";
import { graphStore } from "../store/graphStore.js";
import { decimalSeparator, formatReading } from "../utils/displayFormat.js";
import { el, patch } from "./dom.js";
import { overlayCanvas } from "./overlayCanvas.js";
import { plot, plotLayout, pointIn } from "./plot.js";
import { snapAt } from "./snap.js";
import { swatch } from "./swatch.js";
import { currentTheme, themeStore } from "./theme.js";
import { watch } from "./view.js";
import { onFrame } from "./viewport.js";

/** @import { SnapItem, SnapResult } from "../chart/crosshair/index.js" */
/** @import { Point } from "./plot.js" */

/** Where the pointer is while it is over the plot. @type {Point | null} */
let pointer = null;
/** @type {SnapResult | null} */
let snap = null;
let interacting = false;
let frame = 0;

const canvas = overlayCanvas(update);
const tooltip = el("div", { class: "chart-tooltip", hidden: true });

export const crosshair = [canvas, tooltip];

/**
 * Split at the decimal separator so the values line up on it. Categories stay
 * whole.
 * @param {SnapItem} item
 */
function row({ label, value, valueLabel, color, lineStyle }) {
	const text = valueLabel ?? formatReading(value);
	const at = valueLabel === undefined ? text.indexOf(decimalSeparator()) : -1;
	const end = at < 0 ? text.length : at;
	return el(
		"div",
		{ class: "chart-tooltip-item-row" },
		el(
			"span",
			{ class: "chart-tooltip-item-label" },
			swatch(color, lineStyle),
			`${label}:`,
		),
		el("span", { class: "chart-tooltip-value-int" }, text.slice(0, end)),
		el("span", { class: "chart-tooltip-value-dec" }, text.slice(end)),
	);
}

function draw() {
	frame = 0;
	const visible = graphStore.getState().crosshairVisible && !interacting;
	const pos = visible ? pointer : null;
	snap = pos && snapAt(pos);
	const { width, height, padding } = plotLayout();
	const { snapLineColor, plotBg } = currentTheme();
	drawCanvas({
		canvas,
		snap,
		pos,
		snapLineColor,
		padding,
		width,
		height,
		plotBg,
	});
	if (!snap || !pos) {
		tooltip.hidden = true;
		return;
	}
	const { entries } = snap;
	patch(
		tooltip,
		el(
			"div",
			{
				class: "chart-tooltip",
				style: { left: `${pos.x + 12}px`, top: `${pos.y + 15}px` },
			},
			entries.map(({ xAxisName, xLabel, items }) =>
				el(
					"div",
					{ class: "chart-tooltip-group" },
					el(
						"div",
						{ class: "chart-tooltip-x-label" },
						entries.length > 1 && `${xAxisName}: `,
						xLabel,
					),
					items.map(row),
				),
			),
		),
	);
	tooltip.hidden = false;
}

function update() {
	frame ||= requestAnimationFrame(draw);
}

/** @param {Point | null} point */
function follow(point) {
	pointer = point;
	update();
}
plot.addEventListener("pointermove", (event) => follow(pointIn(event)));
plot.addEventListener("pointerleave", () => follow(null));

onFrame((view) => {
	interacting = view.interacting;
	update();
});
watch(
	graphStore,
	(s) => [s.crosshairVisible, s.series, s.datasets, s.xAxes, s.yAxes],
	update,
);
watch(themeStore, (s) => [s.name], update);

window.addEventListener("keydown", (event) => {
	if (!snap || !shouldCopyTooltip(event)) return;
	event.preventDefault();
	void copySnap(snap);
});

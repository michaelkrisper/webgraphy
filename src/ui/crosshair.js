// The line that follows the pointer, with the values nearest to it.

import { copySnap, shouldCopyTooltip } from "../chart/crosshair/copyTooltip.js";
import { drawMarks } from "../chart/crosshair/drawMarks.js";
import { graphStore } from "../store/graphStore.js";
import { decimalSeparator, formatReading } from "../utils/displayFormat.js";
import { el } from "./dom.js";
import { overlayCanvas } from "./overlayCanvas.js";
import { plot, plotLayout, pointIn } from "./plot.js";
import { snapAt } from "./snap.js";
import { swatch } from "./swatch.js";
import { currentTheme, themeStore } from "./theme.js";
import { watch } from "./view.js";
import { onFrame } from "./viewport.js";

/** @import { SnapGroup, SnapItem, SnapResult } from "../chart/crosshair/computeSnap.js" */
/** @import { Point } from "./plot.js" */

/** Where the pointer is while it is over the plot. @type {Point | null} */
let pointer = null;
/** @type {SnapResult | null} */
let snap = null;
let interacting = false;
let frame = 0;

const { canvas, paint } = overlayCanvas(update);
const tooltip = el("div", { class: "chart-tooltip", hidden: true });

export const crosshair = [canvas, tooltip];

// With the pointer only the texts change, so they are written straight into
// the tooltip, which is built again when other series are in it.
let shown = "";
/** @type {Text[]} */
let texts = [];

const text = () => {
	const node = new Text();
	texts.push(node);
	return node;
};

/** @param {SnapItem} item */
const row = ({ label, color, lineStyle }) =>
	el(
		"div",
		{ class: "chart-tooltip-item-row" },
		el(
			"span",
			{ class: "chart-tooltip-item-label" },
			swatch(color, lineStyle),
			`${label}:`,
		),
		el("span", { class: "chart-tooltip-value-int" }, text()),
		el("span", { class: "chart-tooltip-value-dec" }, text()),
	);

/**
 * Split at the decimal separator so the values line up on it. Categories stay
 * whole.
 * @param {SnapItem} item
 */
function valueOf({ value, valueLabel }) {
	if (valueLabel !== undefined) return [valueLabel, ""];
	const reading = formatReading(value);
	const at = reading.indexOf(decimalSeparator());
	return at < 0 ? [reading, ""] : [reading.slice(0, at), reading.slice(at)];
}

/** @param {readonly SnapGroup[]} groups */
function fill(groups) {
	const several = groups.length > 1;
	const content = JSON.stringify(
		groups.map(({ xAxisName, items }) => [
			xAxisName,
			items.map(({ label, color, lineStyle }) => [label, color, lineStyle]),
		]),
	);
	if (content !== shown) {
		shown = content;
		texts = [];
		tooltip.replaceChildren(
			...groups.map(({ xAxisName, items }) =>
				el(
					"div",
					{ class: "chart-tooltip-group" },
					el(
						"div",
						{ class: "chart-tooltip-x-label" },
						several && `${xAxisName}: `,
						text(),
					),
					items.map(row),
				),
			),
		);
	}
	groups
		.flatMap(({ xLabel, items }) => [xLabel, ...items.flatMap(valueOf)])
		.forEach((value, i) => {
			if (texts[i].data !== value) texts[i].data = value;
		});
}

function draw() {
	frame = 0;
	const pos =
		graphStore.getState().crosshairVisible && !interacting ? pointer : null;
	snap = pos && snapAt(pos);
	if (!snap || !pos) {
		paint(null);
		tooltip.hidden = true;
		return;
	}
	const { entries } = snap;
	const { width, height, padding } = plotLayout();
	const { snapLineColor: lineColor, plotBg } = currentTheme();
	const marks = { snap, x: pos.x, lineColor, plotBg, padding, width, height };
	paint((ctx) => drawMarks(ctx, marks));
	fill(entries);
	tooltip.style.left = `${pos.x + 12}px`;
	tooltip.style.top = `${pos.y + 15}px`;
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

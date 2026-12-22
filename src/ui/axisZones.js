// The strips along the axes: each moves, fits and renames its own axis, with
// the mouse or, focused, from the keyboard.

import { axisZoneDescription, axisZoneLabel } from "../chart/axisZoneLabel.js";
import { axisTitle } from "../chart/chartLayout.js";
import { graphStore } from "../store/graphStore.js";
import { axisStepForKey } from "../utils/keyboard.js";
import { hasKey, SHORTCUTS } from "../utils/shortcuts.js";
import { customYAxisTitle } from "../utils/yAxisTitle.js";
import { editAxisRange } from "./axisRange.js";
import { el } from "./dom.js";
import { fitAxis } from "./fits.js";
import { plot, plotLayout, plotSize, pointIn } from "./plot.js";
import { view, watch } from "./view.js";
import { stepAxis } from "./viewport.js";

/** @import { XAxisConfig, YAxisConfig } from "../services/persistence.js" */
/** @import { Kind } from "./viewport.js" */

/** The title takes this much of a y axis at its outer edge, */
const Y_TITLE_PX = 16;
/** and of an x axis from here above its baseline. */
const X_TITLE_PX = 30;

/**
 * @param {Kind} kind
 * @param {XAxisConfig | YAxisConfig} axis
 * @param {Record<string, string>} style where it is
 * @param {(event: MouseEvent) => boolean} onTitle
 */
function zone(kind, axis, style, onTitle) {
	const { id } = axis;
	const title = axisTitle(axis, plotLayout(), graphStore.getState().series);
	/** @param {Event} event */
	const itself = (event) => /** @type {HTMLElement} */ (event.currentTarget);
	/** @param {KeyboardEvent} event */
	const press = (event) => {
		// With a modifier a key means the whole chart.
		if (event.ctrlKey || event.metaKey || event.altKey) return false;
		const step = axisStepForKey(event.key, kind);
		if (step) stepAxis(kind, id, step);
		else if (hasKey(SHORTCUTS.axisAutoScale, event.key)) fitAxis(kind, id);
		else if (hasKey(SHORTCUTS.axisRange, event.key))
			editAxisRange(itself(event), kind, id);
		else if (hasKey(SHORTCUTS.axisRename, event.key))
			rename(itself(event), kind, id, title);
		else return false;
		return true;
	};
	return el("div", {
		key: `${kind} ${id}`,
		class: "axis-zone",
		role: "group",
		tabindex: 0,
		"data-kind": kind,
		"data-axis": id,
		"aria-label": axisZoneLabel(kind, id, title),
		"aria-description": axisZoneDescription(kind),
		style,
		onkeydown: (/** @type {KeyboardEvent} */ event) => {
			if (!press(event)) return;
			event.preventDefault();
			// The chart would move the other axes too.
			event.stopPropagation();
		},
		oncontextmenu: (/** @type {MouseEvent} */ event) => {
			event.preventDefault();
			editAxisRange(itself(event), kind, id);
		},
		ondblclick: (/** @type {MouseEvent} */ event) => {
			if (onTitle(event)) rename(itself(event), kind, id, title);
			else fitAxis(kind, id, pointIn(event));
		},
	});
}

const zones = view(() => {
	const { padding, width, xAxes, yAxes, ...layout } = plotLayout();
	return el(
		"div",
		null,
		xAxes.map((axis, i) => {
			const { height, cumulativeOffset, titleBottom } = layout.xRows[i];
			return zone(
				"x",
				axis,
				{
					left: `${padding.left}px`,
					right: `${padding.right}px`,
					bottom: `${padding.bottom - cumulativeOffset - height}px`,
					height: `${height}px`,
				},
				(event) => event.offsetY >= titleBottom - X_TITLE_PX,
			);
		}),
		yAxes.map((axis) => {
			const { total } = layout.gutters[axis.id];
			const isLeft = axis.position === "left";
			return zone(
				"y",
				axis,
				{
					left: `${
						isLeft
							? padding.left - layout.leftOffsets[axis.id] - total
							: width - padding.right + layout.rightOffsets[axis.id]
					}px`,
					width: `${total}px`,
					top: `${padding.top}px`,
					bottom: `${padding.bottom}px`,
				},
				(event) => (isLeft ? event.offsetX : total - event.offsetX) <= Y_TITLE_PX,
			);
		}),
	);
});
watch(graphStore, () => [plotLayout()], zones.refresh);
watch(plotSize, () => [plotLayout()], zones.refresh);

export const axisZones = zones.node;

/**
 * Lets the user type a title in place of the one shown. Leaving the field
 * keeps it, Escape does not.
 * @param {HTMLElement} source the zone of the axis
 * @param {Kind} kind
 * @param {string} id
 * @param {string} title
 */
function rename(source, kind, id, title) {
	let typed = true;
	const { offsetLeft: left, offsetTop: top, offsetWidth: width } = source;
	const field = el("input", {
		class: "axis-rename",
		"data-kind": kind,
		value: title,
		"aria-label": `Rename ${kind.toUpperCase()} axis ${id.replace(/^axis-/, "")}`,
		"aria-description":
			kind === "x"
				? "Title shown under the axis; saved when you leave the field"
				: "Title shown beside the axis, saved when you leave the field; leave it empty for the series names",
		style: titlePlace(kind, id, left, top, width),
		onkeydown: (/** @type {KeyboardEvent} */ event) => {
			if (event.key !== "Enter" && event.key !== "Escape") return;
			typed = event.key === "Enter";
			source.focus();
		},
		onblur: () => {
			field.remove();
			if (typed) setTitle(kind, id, field.value);
		},
	});
	plot.append(field);
	field.focus();
	field.select();
}

/**
 * Over the drawn title; on a y axis level with its middle and reaching into
 * the plot.
 * @param {Kind} kind
 * @param {string} id
 * @param {number} left of the zone
 * @param {number} top
 * @param {number} zoneWidth
 */
function titlePlace(kind, id, left, top, zoneWidth) {
	const { xRows, leftAxes, padding, chartHeight, width } = plotLayout();
	if (kind === "x") {
		const row = xRows.find((x) => x.id === id);
		return { top: `${top + (row?.titleBottom ?? 0) - 13}px` };
	}
	const isLeft = leftAxes.some((axis) => axis.id === id);
	return {
		top: `${padding.top + chartHeight / 2 - 10}px`,
		...(isLeft
			? { left: `${left}px` }
			: { right: `${width - left - zoneWidth}px` }),
	};
}

/**
 * @param {Kind} kind
 * @param {string} id
 * @param {string} typed
 */
function setTitle(kind, id, typed) {
	const { series, yAxes, updateXAxis, updateYAxis } = graphStore.getState();
	if (kind === "x") {
		updateXAxis(id, { name: typed.trim() });
		return;
	}
	const title = customYAxisTitle(
		typed,
		series.filter((s) => s.yAxisId === id),
	);
	if (title !== yAxes.find((axis) => axis.id === id)?.title)
		updateYAxis(id, { title });
}

// The plotted series, one row each, in drawing order.

import {
	ArrowUpDown,
	CornerLeftUp,
	Eye,
	EyeOff,
	GripVertical,
	Hash,
	MoveHorizontal,
	Plus,
	Rows3,
	Spline,
	Trash2,
} from "../icons/iconData.js";
import { graphStore, withHistory } from "../store/graphStore.js";
import { deleteWithUndo, UNDO_HINT } from "../store/undoToast.js";
import {
	firstFreeYAxisSlot,
	ownsYAxisRow,
	usedYAxes,
	yAxisSlot,
} from "../utils/yAxisSlots.js";
import { el, part, svg } from "./dom.js";
import { icon, iconButton } from "./icon.js";
import { OPENS_POPOVER, toggleMenu } from "./popover.js";
import { section } from "./section.js";
import { styleButton } from "./stylePicker.js";
import { view, watch } from "./view.js";

/** @import { SeriesConfig, YAxisConfig } from "../services/persistence.js" */
/** @import { MenuItem } from "./popover.js" */

/** Pointer travel that turns a press on the handle into a drag. */
const DRAG_THRESHOLD_PX = 5;

let open = true;
/** The row being dragged and where it would land.
 * @type {{ id: string, index: number } | null} */
let drag = null;

/** @param {SeriesConfig} series */
const nameOf = (series) => series.name || series.yColumn;

/**
 * @param {PointerEvent} press
 * @param {string} id
 */
function startDrag(press, id) {
	if (press.button !== 0) return;
	press.preventDefault();
	// Measured once: the rows move while dragging.
	const others = [...node.querySelectorAll("li")]
		.filter((row) => row.dataset.seriesId !== id)
		.map((row) => {
			const { top, height } = row.getBoundingClientRect();
			return top + height / 2;
		});
	const ended = new AbortController();
	const { signal } = ended;
	/** @param {boolean} apply */
	const end = (apply) => {
		ended.abort();
		if (!drag) return;
		const { index } = drag;
		drag = null;
		refresh();
		if (apply) graphStore.getState().reorderSeries(id, index);
	};
	window.addEventListener(
		"pointermove",
		({ clientY }) => {
			if (!drag && Math.abs(clientY - press.clientY) <= DRAG_THRESHOLD_PX) return;
			const below = others.findIndex((middle) => clientY < middle);
			const index = below < 0 ? others.length : below;
			if (drag?.index === index) return;
			drag = { id, index };
			refresh();
		},
		{ signal },
	);
	addEventListener("pointerup", () => end(true), { signal });
	addEventListener("pointercancel", () => end(false), { signal });
}

/** The series in the order shown, the dragged one where it would land. */
function rowsInOrder() {
	const { series } = graphStore.getState();
	const dragged = drag && series.find((s) => s.id === drag?.id);
	return drag && dragged
		? series.filter((s) => s !== dragged).toSpliced(drag.index, 0, dragged)
		: series;
}

/** @param {SeriesConfig} series @param {number} slot */
function moveToYAxis(series, slot) {
	const {
		series: all,
		yAxes,
		updateYAxis,
		updateSeries,
	} = graphStore.getState();
	const id = `axis-${slot}`;
	withHistory(`move '${nameOf(series)}' to Y axis ${slot}`, () => {
		if (!all.some((s) => s.yAxisId === id)) {
			// Its present axis frees up if nothing else is on that one.
			const leftTaken = all.some(
				(s) =>
					s.id !== series.id &&
					yAxes.find((a) => a.id === s.yAxisId)?.position === "left",
			);
			updateYAxis(id, { position: leftTaken ? "right" : "left" });
		}
		updateSeries(series.id, { yAxisId: id });
	});
}

/**
 * The axes in use, titled as the chart draws them, and a new one.
 * @param {SeriesConfig} series
 * @returns {MenuItem[]}
 */
function yAxisItems(series) {
	const { series: all, yAxes } = graphStore.getState();
	const free = firstFreeYAxisSlot(all);
	const newAxis = free
		? {
				title: `Move to Y axis ${free}`,
				description: `Moves the series onto its own Y axis ${free}`,
				run: () => moveToYAxis(series, free),
			}
		: {
				title: "All 9 Y axes are in use",
				description: "All 9 Y axes are in use",
				disabled: true,
				run: () => {},
			};
	return [
		...usedYAxes(all, yAxes).map(({ slot, title, colors }) => ({
			icon: el("b", null, `Y${slot}`),
			label: title,
			title: `Y axis ${slot}: ${title}`,
			description: `Moves the series onto Y axis ${slot}, sharing its range`,
			active: slot === yAxisSlot(series.yAxisId),
			trailing: el(
				"span",
				{ class: "sc-axis-swatches", "aria-hidden": true },
				colors.map((color) =>
					el("span", { class: "sc-axis-swatch", style: { background: color } }),
				),
			),
			run: () => moveToYAxis(series, slot),
		})),
		{ icon: icon(Plus, 14), label: "New axis", ...newAxis },
	];
}

/** @param {SeriesConfig} series */
function yAxisButton(series) {
	const slot = yAxisSlot(series.yAxisId);
	const alone = graphStore.getState().series.length <= 1;
	return el(
		"button",
		{
			type: "button",
			class: "sc-btn sc-btn--axis",
			disabled: alone,
			title: "Select Y axis",
			"aria-label": "Select Y axis",
			"aria-description": alone
				? `${nameOf(series)} is on Y axis ${slot}; with one series there is no other axis to move to`
				: `${nameOf(series)} is on Y axis ${slot}. Opens the axes in use and New axis`,
			...OPENS_POPOVER,
			onclick: (/** @type {MouseEvent} */ event) =>
				toggleMenu(event, "Y axis", yAxisItems(series)),
		},
		`Y${slot}`,
	);
}

/** @param {"left" | "right"} side */
const sideIcon = (side) =>
	svg(
		"svg",
		{
			width: 16,
			height: 16,
			viewBox: "0 0 16 16",
			fill: "none",
			stroke: "currentColor",
			"stroke-width": 2,
			"aria-hidden": true,
		},
		svg("path", {
			d:
				side === "left"
					? "M3 13V2m-2 3l2-3 2 3M3 13h11m-3-2l3 2-3 2"
					: "M13 13V2m-2 3l2-3 2 3M13 13H2m3-2l-3 2 3 2",
		}),
	);

/**
 * Side, grid and scale, on the first row of each axis.
 * @param {YAxisConfig} axis
 */
function yAxisSettings({ id, position, showGrid, scale }) {
	const { updateYAxis, setAxisScale } = graphStore.getState();
	const slot = yAxisSlot(id);
	const log = scale === "log";
	return [
		iconButton(
			sideIcon(position),
			position === "left" ? "Left Axis" : "Right Axis",
			`Y${slot} is drawn on the ${position}; moves it to the other side of the chart`,
			() => updateYAxis(id, { position: position === "left" ? "right" : "left" }),
			{ class: "sc-btn", "aria-label": "Toggle Left/Right Axis" },
		),
		iconButton(
			icon(Rows3, 16),
			"Toggle Grid",
			`Horizontal grid lines at the Y${slot} ticks`,
			() => updateYAxis(id, { showGrid: !showGrid }),
			{
				class: showGrid ? "sc-btn" : "sc-btn sc-btn--off",
				"aria-pressed": showGrid,
			},
		),
		iconButton(
			"log",
			log
				? "Logarithmic Y Scale (click for linear)"
				: "Linear Y Scale (click for logarithmic)",
			`Switches Y${slot} between a linear and a logarithmic scale`,
			() => setAxisScale("y", id, log ? "linear" : "log"),
			{
				class: `sc-btn sc-btn--log ${log ? "" : "sc-btn--off"}`,
				"aria-label": "Logarithmic Y Scale",
				"aria-pressed": log,
			},
		),
	];
}

/** @param {SeriesConfig} series @param {string} sourceId @param {string} column */
function plotOtherColumn(series, sourceId, column) {
	// A name that just mirrors the column follows it; a custom one stays.
	const mirrored = !series.name || series.name === series.yColumn;
	graphStore.getState().updateSeries(series.id, {
		sourceId,
		yColumn: column,
		...(mirrored && { name: column }),
	});
}

/** @param {SeriesConfig} series */
function columnSelect(series) {
	const { datasets } = graphStore.getState();
	/** @type {{ sourceId: string, column: string }[]} */
	const choices = [];
	let chosen = -1;
	const groups = datasets.map((dataset) =>
		el(
			"optgroup",
			{ label: dataset.name },
			dataset.columns.map((column) => {
				const current = dataset.id === series.sourceId && column === series.yColumn;
				if (column === dataset.xAxisColumn && !current) return null;
				const index = choices.push({ sourceId: dataset.id, column }) - 1;
				if (current) chosen = index;
				return el("option", { value: index }, column);
			}),
		),
	);
	return el(
		"select",
		{
			class: "sc-select",
			title: "Y Column",
			"aria-label": `Y Column for ${nameOf(series)}`,
			"aria-description":
				"Data column this series plots; another choice replots it",
			value: chosen,
			onchange: (/** @type {Event} */ event) => {
				const field = /** @type {HTMLSelectElement} */ (event.target);
				const { sourceId, column } = choices[Number(field.value)];
				plotOtherColumn(series, sourceId, column);
			},
		},
		groups,
	);
}

/**
 * @param {SeriesConfig} series
 * @param {YAxisConfig | undefined} axis with its settings in this row
 */
function seriesRow(series, axis) {
	const state = graphStore.getState();
	const { id, hidden = false } = series;
	const name = nameOf(series);
	return el(
		"div",
		{ class: hidden ? "sc-row sc-row--hidden" : "sc-row" },
		el(
			"div",
			{
				class: "sc-drag-handle",
				title: "Drag to reorder",
				"aria-hidden": true,
				onpointerdown: (/** @type {PointerEvent} */ event) => startDrag(event, id),
			},
			icon(GripVertical, 14),
		),
		yAxisButton(series),
		axis
			? yAxisSettings(axis)
			: el(
					"div",
					{
						class: "sc-shared-axis",
						title: `Side, grid and scale of Y${yAxisSlot(series.yAxisId)} are set on its first row`,
					},
					icon(CornerLeftUp, 12),
				),
		styleButton(series),
		el(
			"div",
			{ class: "sc-column-cell" },
			iconButton(
				icon(hidden ? EyeOff : Eye, 14),
				hidden ? "Show Series" : "Hide Series",
				hidden
					? `Draws ${name} on the chart again`
					: `Takes ${name} off the chart and the legend; its settings are kept`,
				() => state.updateSeriesVisibility(id, !hidden),
				{ class: "sc-btn sc-eye" },
			),
			columnSelect(series),
		),
		iconButton(
			icon(Trash2, 16),
			"Delete",
			`Removes ${name} from the chart. ${UNDO_HINT}`,
			() => deleteWithUndo(name, () => state.removeSeries(id)),
			{ class: "sc-btn sc-btn--danger", "aria-label": "Delete Series" },
		),
	);
}

const columnHeads = () => {
	/** @param {string} title @param {import("./dom.js").Child} content @param {string} [className] */
	const head = (title, content, className = "sb-series-header-cell") =>
		el("div", { title, class: className }, content);
	return el(
		"div",
		{ class: "sb-series-header" },
		head("Drag to reorder", icon(ArrowUpDown, 12)),
		head("Y axis #", icon(Hash, 12)),
		head("Y axis side (L/R)", icon(MoveHorizontal, 12)),
		head("Y axis grid", icon(Rows3, 12)),
		head(
			"Y axis log scale",
			"log",
			"sb-series-header-cell sb-series-header-cell--log",
		),
		head("Color, line and point style", icon(Spline, 12)),
		head("Data Column", "Column", "sb-series-header-cell--text"),
	);
};

/** @param {SeriesConfig} series */
function listEntry(series) {
	const { id } = series;
	const {
		series: all,
		datasets,
		yAxes,
		setHighlightedSeries,
	} = graphStore.getState();
	const axis = ownsYAxisRow(all, series)
		? yAxes.find((a) => a.id === series.yAxisId)
		: undefined;
	const dragged = drag?.id === id;
	return part(
		id,
		[
			series,
			datasets,
			all.length > 1,
			dragged,
			axis?.position,
			axis?.showGrid,
			axis?.scale,
		],
		() =>
			el(
				"li",
				{
					"data-series-id": id,
					class: dragged ? "sb-series-row sb-series-row--ghost" : "sb-series-row",
					onmouseenter: () => setHighlightedSeries(id),
					onmouseleave: () => setHighlightedSeries(null),
				},
				seriesRow(series, axis),
			),
	);
}

function seriesTable() {
	const { series } = graphStore.getState();
	if (series.length === 0)
		return el("p", { class: "sb-empty" }, "Add columns from data sources");
	return el(
		"div",
		{ class: drag ? "sb-series-list--dragging" : null },
		columnHeads(),
		el("ul", { class: "sb-series-rows" }, rowsInOrder().map(listEntry)),
	);
}

const { node, refresh } = view(() =>
	section(
		{
			title: "Data Series",
			description: "Shows or hides the list of plotted series and their settings",
			open,
			onToggle: () => {
				open = !open;
				refresh();
			},
		},
		seriesTable,
	),
);

// Of the Y axes only what is shown here: their ranges change with every zoom.
watch(
	graphStore,
	(s) => [
		s.datasets,
		s.series,
		s.yAxes.map((a) => `${a.position} ${a.showGrid} ${a.scale}`).join(),
	],
	refresh,
);

export const seriesList = node;

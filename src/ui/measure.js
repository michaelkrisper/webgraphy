// Measuring on the plot: a click pins cursor A, the next one B, and a panel
// shows the values and what lies between them. Another panel has statistics
// of the visible range.

import { drawPins } from "../chart/measure/drawPins.js";
import {
	buildReadout,
	DASH,
	formatNumber,
} from "../chart/measure/measureFormat.js";
import { measureKeyAction } from "../chart/measure/measureKeys.js";
import {
	addPin,
	NO_PINS,
	pinFromSnap,
	removePin,
} from "../chart/measure/pins.js";
import { buildStatsRows } from "../chart/measure/visibleStats.js";
import { X } from "../icons/iconData.js";
import { graphStore } from "../store/graphStore.js";
import { getAxisById } from "../utils/axisId.js";
import { formatCount } from "../utils/displayFormat.js";
import { SHORTCUTS, shortcutHint } from "../utils/shortcuts.js";
import { surfaceOf } from "./chartInput.js";
import { el } from "./dom.js";
import { icon } from "./icon.js";
import { overlayCanvas } from "./overlayCanvas.js";
import { plot, plotData, plotLayout, plotSize, pointIn } from "./plot.js";
import { snapAt } from "./snap.js";
import { swatch } from "./swatch.js";
import { currentTheme, themeStore } from "./theme.js";
import { memo, view, watch } from "./view.js";
import { liveAxes, onFrame } from "./viewport.js";

/** @import { Pin, PinId, PinPair } from "../chart/measure/pins.js" */
/** @import { Child } from "./dom.js" */

/** A press that moves further than this is a pan, not a click. */
const CLICK_SLOP_PX = 4;
/** Room for the tags of the pins above the panels. */
const TAGS_PX = 26;
/** The statistics wait for the view to rest before going through the data. */
const STATS_SETTLE_MS = 150;
const PIN_IDS = /** @type {const} */ (["a", "b"]);

/** @type {PinPair} */
let pins = NO_PINS;
let statsOpen = false;
/** @type {ReturnType<typeof buildStatsRows>} */
let statsRows = [];

/** Without the points of series that were since hidden or deleted, and none at
 * all once nothing is left to measure. */
const shownPins = memo(
	(
		/** @type {PinPair} */ { a, b },
		/** @type {ReturnType<typeof plotData>["metadata"]} */ metadata,
	) => {
		const live = new Set(metadata.map((m) => m.series.id));
		/** @param {Pin | null} pin */
		const keep = (pin) =>
			pin && { ...pin, points: pin.points.filter((p) => live.has(p.seriesId)) };
		const kept = { a: keep(a), b: keep(b) };
		return kept.a?.points.length || kept.b?.points.length ? kept : NO_PINS;
	},
);
const currentPins = () => shownPins(pins, plotData().metadata);

// ── What is drawn on the plot ─────────────────────────

const { canvas, paint } = overlayCanvas(draw);

/** @param {PinId} id */
const tag = (id) =>
	el(
		"div",
		{ class: "pin-tag", hidden: true },
		el("span", { "aria-hidden": true }, id.toUpperCase()),
		el(
			"button",
			{
				type: "button",
				class: "pin-tag-close",
				"aria-label": `Remove cursor ${id.toUpperCase()}`,
				"aria-description":
					id === "a"
						? "Removes this measurement cursor; B, if set, becomes A"
						: "Removes this measurement cursor",
				onclick: () => setPins(removePin(pins, id)),
			},
			"×",
		),
	);
const tags = { a: tag("a"), b: tag("b") };

function draw() {
	const shown = currentPins();
	if (shown === NO_PINS) {
		paint(null);
		for (const id of PIN_IDS) tags[id].hidden = true;
		return;
	}
	const { xAxes, yAxes } = liveAxes();
	const { width, height, padding } = plotLayout();
	const { snapLineColor, plotBg } = currentTheme();
	paint((ctx) => {
		const at = drawPins(ctx, {
			pins: shown,
			xRange: (id) => getAxisById(xAxes, id),
			yRange: (id) => getAxisById(yAxes, id),
			width,
			height,
			padding,
			lineColor: snapLineColor,
			plotBg,
		});
		for (const id of PIN_IDS) {
			tags[id].hidden = at[id] === null;
			tags[id].style.left = `${at[id]}px`;
			tags[id].style.top = `${padding.top}px`;
		}
	});
}

// ── Panels ────────────────────────────────────────────

/**
 * @param {object} panel
 * @param {string} panel.name
 * @param {string} panel.title
 * @param {string} panel.closeLabel
 * @param {string} panel.closeDescription
 * @param {() => void} panel.close
 * @param {Child} panel.columns header cells after the series
 * @param {Child} panel.rows
 */
const panel = ({
	name,
	title,
	closeLabel,
	closeDescription,
	close,
	columns,
	rows,
}) =>
	el(
		"section",
		{ key: name, class: "measure-panel", "aria-label": name },
		el(
			"div",
			{ class: "measure-panel-header" },
			el("span", { class: "measure-panel-title" }, title),
			el(
				"button",
				{
					type: "button",
					class: "measure-panel-close",
					"aria-label": closeLabel,
					"aria-description": closeDescription,
					onclick: close,
				},
				icon(X, 12),
			),
		),
		el(
			"table",
			{ class: "measure-table" },
			el(
				"thead",
				null,
				el(
					"tr",
					null,
					column(el("span", { class: "measure-sr-only" }, "Series")),
					columns,
				),
			),
			el("tbody", null, rows),
		),
	);

/** @param {Child} label @param {string} [title] */
const column = (label, title) => el("th", { scope: "col", title }, label);

/**
 * @param {string} key
 * @param {Child} header
 * @param {readonly (string | number | undefined)[]} values
 * @param {string} [className]
 */
const row = (key, header, values, className) =>
	el(
		"tr",
		{ key, class: className },
		el("th", { scope: "row" }, header),
		values.map((value) => el("td", null, value ?? "")),
	);

/** @param {Pin} a @param {Pin | null} b */
function readoutPanel(a, b) {
	const { xAxes, yAxes } = graphStore.getState();
	const { xRows, seriesRows, hasB, showRatio } = buildReadout(
		a,
		b,
		xAxes,
		yAxes,
		plotData().xAxisNames,
	);
	return panel({
		name: "Cursor measurement",
		title: hasB ? "Cursors A → B" : "Cursor A — click to set B",
		closeLabel: "Clear cursors",
		closeDescription: `Removes cursors A and B and this readout (${shortcutHint(SHORTCUTS.clearPins)})`,
		close: () => setPins(NO_PINS),
		columns: [
			column("A"),
			hasB && [
				column("B"),
				column("Δ"),
				column("Δ/Δx"),
				showRatio && column("B/A", "Ratio B / A (log axes)"),
			],
		],
		rows: [
			xRows.map((x) =>
				row(
					x.xAxisId,
					x.name,
					hasB
						? [x.a, x.b, x.delta ?? DASH, "", ...(showRatio ? [x.ratio] : [])]
						: [x.a],
					"measure-x-row",
				),
			),
			seriesRows.map((s) =>
				row(
					s.seriesId,
					[swatch(s.color, s.lineStyle), s.label],
					hasB
						? [
								s.a,
								s.b,
								s.delta ?? DASH,
								s.slope ?? DASH,
								...(showRatio ? [s.ratio] : []),
							]
						: [s.a],
				),
			),
		],
	});
}

const statsPanel = () =>
	panel({
		name: "Visible range statistics",
		title: "Visible range",
		closeLabel: "Close statistics",
		closeDescription: `Hides the visible range statistics (${shortcutHint(SHORTCUTS.toggleStats)} shows them again)`,
		close: () => showStats(false),
		columns: ["n", "min", "max", "mean", "std"].map((name) => column(name)),
		rows: statsRows.map(
			({ seriesId, label, color, lineStyle, categorical, stats }) =>
				row(
					seriesId,
					[swatch(color, lineStyle), label],
					[
						formatCount(stats?.n ?? 0),
						.../** @type {const} */ (["min", "max", "mean", "std"]).map((key) =>
							stats && !categorical ? formatNumber(stats[key]) : DASH,
						),
					],
				),
		),
	});

const panels = view(() => {
	const { a, b } = currentPins();
	const { padding } = plotLayout();
	return el(
		"div",
		{
			class: "measure-panels",
			hidden: !a && !statsOpen,
			style: {
				left: `${padding.left + 8}px`,
				top: `${padding.top + TAGS_PX}px`,
			},
		},
		a && readoutPanel(a, b),
		statsOpen && statsPanel(),
	);
});

export const measureTools = [canvas, tags.a, tags.b, panels.node];

// ── What changes them ─────────────────────────────────

/** @param {PinPair} next */
function setPins(next) {
	pins = next;
	update();
}

function update() {
	draw();
	panels.refresh();
}

/** @type {ReturnType<typeof setTimeout> | undefined} */
let statsDue;

function computeStats() {
	const { series, datasets, xAxes, yAxes } = graphStore.getState();
	statsRows = buildStatsRows(series, datasets, xAxes, yAxes);
	panels.refresh();
}

/** @param {boolean} open */
function showStats(open) {
	statsOpen = open;
	if (open) computeStats();
	panels.refresh();
}

onFrame(draw);
watch(
	graphStore,
	(s) => [s.series, s.datasets, s.xAxes, s.yAxes],
	() => {
		if (graphStore.getState().datasets.length === 0) {
			pins = NO_PINS;
			statsOpen = false;
		}
		update();
		clearTimeout(statsDue);
		if (statsOpen) statsDue = setTimeout(computeStats, STATS_SETTLE_MS);
	},
);
watch(plotSize, () => [plotLayout()], panels.refresh);
watch(themeStore, (s) => [s.name], draw);

/** Where the button went down for a plain click on the plot.
 * @type {MouseEvent | null} */
let press = null;
/** The pins before the first click of a double click, which fits the axes
 * instead. */
let beforeClick = pins;
plot.addEventListener("pointerdown", (event) => {
	const modified =
		event.ctrlKey || event.metaKey || event.altKey || event.shiftKey;
	press =
		surfaceOf(event) === "plot" && event.button === 0 && !modified ? event : null;
});
plot.addEventListener("click", (event) => {
	if (event.detail <= 1) beforeClick = pins;
	if (
		!press ||
		Math.hypot(event.clientX - press.clientX, event.clientY - press.clientY) >
			CLICK_SLOP_PX
	)
		return;
	press = null;
	if (event.detail > 1) {
		setPins(beforeClick);
		return;
	}
	const snap = snapAt(pointIn(event));
	if (!snap) return;
	// Pins that lost their last point no longer count.
	const present = currentPins() === NO_PINS ? NO_PINS : pins;
	setPins(addPin(present, pinFromSnap(snap)));
});
window.addEventListener("keydown", (event) => {
	const action = measureKeyAction(event);
	if (action === "toggleStats") {
		if (graphStore.getState().datasets.length === 0) return;
		showStats(!statsOpen);
	} else if (action === "clearPins" && currentPins().a) setPins(NO_PINS);
	else if (action === "clearPins" && statsOpen) showStats(false);
	else return;
	event.preventDefault();
});

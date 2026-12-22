// Moving the view with mouse and keyboard. A press or a turn of the wheel on
// the plot moves all axes, on an axis only that one.

import { cropRange, panRange, zoomRange } from "../chart/ranges.js";
import { graphStore } from "../store/graphStore.js";
import {
	hasKey,
	isEditableTarget,
	overlayOwnsKeyboard,
	SHORTCUTS,
} from "../utils/shortcuts.js";
import { el } from "./dom.js";
import { fitAll, fitStacked } from "./fits.js";
import { insideAxes, plot, plotLayout, pointIn, shareOf } from "./plot.js";
import {
	halt,
	holdKey,
	moveTo,
	releaseAllKeys,
	releaseKey,
	revisit,
	setInteracting,
	targetOf,
} from "./viewport.js";

/** @import { Axis, Range } from "../chart/ranges.js" */
/** @import { Point } from "./plot.js" */
/** @import { Kind, Ranges } from "./viewport.js" */

const WHEEL_ZOOM = 1.1;
/** A turn of the wheel counts as over this long after its last event. */
const WHEEL_SETTLE_MS = 300;
/** A zoom box thinner than this is a slip of the hand. */
const MIN_BOX_PX = 5;

const NAVIGATION = [
	SHORTCUTS.panX,
	SHORTCUTS.panY,
	SHORTCUTS.zoomIn,
	SHORTCUTS.zoomOut,
];

/** @typedef {{ kind: Kind, id: string }} Zone the part of the plot an axis has */

/**
 * The zone an event happened on, "plot" for the drawing area, or null for
 * what lies on top of it (legend, buttons, panels).
 * @param {Event} event
 * @returns {Zone | "plot" | null}
 */
export function surfaceOf({ target }) {
	if (!(target instanceof HTMLElement) || !hasData()) return null;
	if (target.matches(".axis-zone")) {
		const { kind, axis } = target.dataset;
		return { kind: /** @type {Kind} */ (kind), id: `${axis}` };
	}
	return target === plot || target instanceof HTMLCanvasElement ? "plot" : null;
}

const hasData = () => graphStore.getState().datasets.length > 0;

/**
 * The axes a gesture moves. Shift widens it on an axis (to all x axes, or to
 * the y axes on the same side) and limits it on the plot (to the x axes).
 * @param {Zone | "plot"} surface
 * @param {boolean} shift
 * @returns {{ x: readonly Axis[], y: readonly Axis[] }}
 */
function axesFor(surface, shift) {
	const { xAxes, yAxes, leftAxes, rightAxes } = plotLayout();
	if (surface === "plot") return { x: xAxes, y: shift ? [] : yAxes };
	const { kind, id } = surface;
	/** @param {Axis} axis */
	const isIt = (axis) => axis.id === id;
	if (kind === "x") return { x: shift ? xAxes : xAxes.filter(isIt), y: [] };
	const side = leftAxes.some(isIt) ? leftAxes : rightAxes;
	return { x: [], y: shift ? side : yAxes.filter(isIt) };
}

/**
 * @param {ReturnType<typeof axesFor>} axes
 * @param {(range: Range, kind: Kind, log: boolean) => Range} change
 * @param {(kind: Kind, id: string) => Range} [from]
 */
function changeRanges(axes, change, from = targetOf) {
	/** @param {Kind} kind @returns {Ranges} */
	const changed = (kind) =>
		Object.fromEntries(
			axes[kind].map(({ id, scale }) => [
				id,
				change(from(kind, id), kind, scale === "log"),
			]),
		);
	return { x: changed("x"), y: changed("y") };
}

// ── Wheel ─────────────────────────────────────────────

/** @type {ReturnType<typeof setTimeout> | undefined} */
let wheelRest;

/** @param {WheelEvent} event */
function onWheel(event) {
	if (!hasData()) return;
	// Over the legend and the like the wheel is still meant for the plot.
	const surface = surfaceOf(event) ?? "plot";
	event.preventDefault();
	// With shift held the browser turns it into a sideways wheel.
	const delta = event.deltaY || event.deltaX;
	if (!delta) return;
	const factor = delta > 0 ? WHEEL_ZOOM : 1 / WHEEL_ZOOM;
	const position = shareOf(pointIn(event));
	setInteracting(true);
	moveTo(
		changeRanges(axesFor(surface, event.shiftKey), (range, kind, log) =>
			zoomRange(range, position[kind], factor, log),
		),
		{ eased: true },
	);
	clearTimeout(wheelRest);
	wheelRest = setTimeout(() => {
		if (!dragging) setInteracting(false);
	}, WHEEL_SETTLE_MS);
}

// ── Dragging ──────────────────────────────────────────

let dragging = false;

/**
 * Follows the pointer until the button is released.
 * @param {(event: PointerEvent) => void} move
 * @param {(event: PointerEvent, cancelled: boolean) => void} [end]
 */
function followPointer(move, end = () => {}) {
	const over = new AbortController();
	const { signal } = over;
	dragging = true;
	window.addEventListener("pointermove", move, { signal });
	for (const type of /** @type {const} */ (["pointerup", "pointercancel"])) {
		window.addEventListener(
			type,
			(event) => {
				over.abort();
				dragging = false;
				showDragMode(event);
				end(event, type === "pointercancel");
				setInteracting(false);
			},
			{ signal },
		);
	}
}

/** @param {PointerEvent} event */
function onPointerDown(event) {
	const surface = surfaceOf(event);
	// The left or the middle button.
	if (!surface || event.button > 1) return;
	const start = pointIn(event);
	if (event.ctrlKey || event.metaKey) {
		if (surface === "plot" && insideAxes(start)) drawZoomBox(start);
		return;
	}
	const axes = axesFor(surface, event.shiftKey);
	/** @type {ReturnType<typeof changeRanges> | undefined} */
	let from;
	followPointer((moveEvent) => {
		if (!from) {
			halt();
			from = changeRanges(axes, (range) => range);
			setInteracting(true);
			plot.dataset.drag = "pan";
		}
		const { x, y } = pointIn(moveEvent);
		const { chartWidth, chartHeight } = plotLayout();
		const by = {
			x: (start.x - x) / chartWidth,
			y: (y - start.y) / chartHeight,
		};
		const origin = from;
		moveTo(
			changeRanges(
				axes,
				(range, kind, log) => panRange(range, by[kind], log),
				(kind, id) => origin[kind][id],
			),
		);
	});
}

/** @param {Point} start */
function drawZoomBox(start) {
	const box = el("div", { class: "zoom-box" });
	/** @param {PointerEvent} event */
	const corners = (event) => {
		const { padding, width, height } = plotLayout();
		const { x, y } = pointIn(event);
		const end = {
			x: Math.min(Math.max(x, padding.left), width - padding.right),
			y: Math.min(Math.max(y, padding.top), height - padding.bottom),
		};
		return {
			low: { x: Math.min(start.x, end.x), y: Math.max(start.y, end.y) },
			high: { x: Math.max(start.x, end.x), y: Math.min(start.y, end.y) },
		};
	};
	setInteracting(true);
	followPointer(
		(event) => {
			const { low, high } = corners(event);
			Object.assign(box.style, {
				left: `${low.x}px`,
				top: `${high.y}px`,
				width: `${high.x - low.x}px`,
				height: `${low.y - high.y}px`,
			});
			plot.append(box);
		},
		(event, cancelled) => {
			box.remove();
			const { low, high } = corners(event);
			if (
				!cancelled &&
				high.x - low.x > MIN_BOX_PX &&
				low.y - high.y > MIN_BOX_PX
			) {
				const from = shareOf(low);
				const to = shareOf(high);
				moveTo(
					changeRanges(axesFor("plot", event.shiftKey), (range, kind, log) =>
						cropRange(range, from[kind], to[kind], log),
					),
				);
			}
		},
	);
}

/** Tells by the cursor what a drag would do.
 * @param {MouseEvent | KeyboardEvent} event */
function showDragMode({ ctrlKey, metaKey, shiftKey }) {
	plot.dataset.drag = ctrlKey || metaKey ? "zoom" : shiftKey ? "x" : "";
}

// ── Keyboard ──────────────────────────────────────────

/** Bindings that act once per press.
 * @type {readonly [shortcut: import("../utils/shortcuts.js").Shortcut, run: () => void][]} */
const COMMANDS = [
	[SHORTCUTS.fitAll, () => fitAll()],
	[SHORTCUTS.stackedFit, fitStacked],
	[SHORTCUTS.viewBack, () => revisit("back")],
	[SHORTCUTS.viewForward, () => revisit("forward")],
];

/** @param {KeyboardEvent} event */
function onKeyDown(event) {
	if (plot.dataset.drag !== "pan") showDragMode(event);
	if (
		event.defaultPrevented ||
		!hasData() ||
		isEditableTarget(event.target) ||
		overlayOwnsKeyboard()
	)
		return;
	const { key, altKey, shiftKey, ctrlKey, metaKey } = event;
	const command = COMMANDS.find(
		([shortcut]) =>
			hasKey(shortcut, key) &&
			altKey === !!shortcut.alt &&
			shiftKey === !!shortcut.shift &&
			!ctrlKey &&
			!metaKey,
	);
	if (command) {
		// Also with nothing to go back to: Alt+Left would leave the page.
		event.preventDefault();
		command[1]();
		return;
	}
	if (key === "Control") holdKey(key);
	if (altKey || !NAVIGATION.some((shortcut) => hasKey(shortcut, key))) return;
	// Ctrl with + and - would zoom the whole page as well.
	if (ctrlKey) event.preventDefault();
	holdKey(key);
}

plot.addEventListener("wheel", onWheel, { passive: false });
plot.addEventListener("pointerdown", onPointerDown);
plot.addEventListener("dblclick", (event) => {
	if (surfaceOf(event) === "plot") fitAll();
});
window.addEventListener("keydown", onKeyDown);
window.addEventListener("keyup", (event) => {
	if (plot.dataset.drag !== "pan") showDragMode(event);
	releaseKey(event.key);
});
// Whatever is released while another window has the focus goes unheard.
addEventListener("blur", () => {
	releaseAllKeys();
	plot.dataset.drag = "";
});

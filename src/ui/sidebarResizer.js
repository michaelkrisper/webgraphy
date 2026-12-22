// The sidebar's left edge: drag it, or focus it and use the arrow keys, to
// change the width; a double click or Home restores the default.

import { hasKey, SHORTCUTS } from "../utils/shortcuts.js";
import { el } from "./dom.js";
import { view } from "./view.js";

const STORAGE_KEY = "webgraphy-sidebar-width";
const DEFAULT_WIDTH = 400;
const MIN_WIDTH = 320;
const MAX_WIDTH = 720;
/** The plot keeps at least this much of the window. */
const MIN_PLOT_WIDTH = 400;
const KEY_STEP = 16;

/** @param {number} width */
const clamp = (width) =>
	Math.round(Math.max(MIN_WIDTH, Math.min(width, largest())));
const largest = () =>
	Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, innerWidth - MIN_PLOT_WIDTH));

/** @param {HTMLElement} sidebar the element to size */
export function sidebarResizer(sidebar) {
	let width = clamp(Number(localStorage.getItem(STORAGE_KEY)) || DEFAULT_WIDTH);
	/** @type {{ x: number, width: number } | null} */
	let dragStart = null;

	/** @param {number} wanted */
	const show = (wanted) => {
		width = clamp(wanted);
		sidebar.style.width = `${width}px`;
		refresh();
	};
	/** @param {number} wanted */
	const store = (wanted) => {
		show(wanted);
		if (width === DEFAULT_WIDTH) localStorage.removeItem(STORAGE_KEY);
		else localStorage.setItem(STORAGE_KEY, `${width}`);
	};
	/** @param {(width: number) => void} apply @param {PointerEvent} event */
	const drag = (apply, { clientX }) => {
		if (dragStart) apply(dragStart.width + dragStart.x - clientX);
	};

	const { node, refresh } = view(() =>
		el("div", {
			class: "sb-resizer",
			role: "separator",
			tabindex: 0,
			title: "Drag to resize; double-click to reset",
			"aria-orientation": "vertical",
			"aria-label": "Sidebar width",
			"aria-description":
				"Drag to resize the sidebar. When focused, Left and Right arrow keys widen and narrow it, Home restores the default width.",
			"aria-valuenow": width,
			"aria-valuemin": MIN_WIDTH,
			"aria-valuemax": largest(),
			onpointerdown: (/** @type {PointerEvent} */ event) => {
				if (event.button !== 0) return;
				event.preventDefault();
				node.setPointerCapture(event.pointerId);
				dragStart = { x: event.clientX, width };
			},
			onpointermove: (/** @type {PointerEvent} */ event) => drag(show, event),
			onpointerup: (/** @type {PointerEvent} */ event) => {
				drag(store, event);
				dragStart = null;
			},
			onpointercancel: () => {
				if (dragStart) show(dragStart.width);
				dragStart = null;
			},
			ondblclick: () => store(DEFAULT_WIDTH),
			onkeydown: (/** @type {KeyboardEvent} */ event) => {
				if (event.ctrlKey || event.altKey || event.metaKey) return;
				if (hasKey(SHORTCUTS.resizeSidebar, event.key))
					store(width + (event.key === "ArrowLeft" ? KEY_STEP : -KEY_STEP));
				else if (hasKey(SHORTCUTS.resetSidebar, event.key)) store(DEFAULT_WIDTH);
				else return;
				// The same keys pan and fit the chart.
				event.preventDefault();
				event.stopPropagation();
			},
		}),
	);
	// A smaller window must still leave the plot its minimum width.
	addEventListener("resize", () => show(width));
	show(width);
	return node;
}

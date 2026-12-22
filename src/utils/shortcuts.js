// Single source of truth for the keyboard bindings. The handlers match keys
// against these entries and the shortcuts dialog renders them, so the list
// a user reads cannot drift from what the code actually does.

/**
 * @typedef {object} Shortcut
 * @property {readonly string[]} keys `KeyboardEvent.key` values that trigger the action.
 * @property {boolean} [ctrl] Only together with Ctrl.
 * @property {boolean} [shift] Only together with Shift.
 * @property {boolean} [alt] Only together with Alt.
 * @property {string} description
 */

export const SHORTCUTS = /** @satisfies {Record<string, Shortcut>} */ (
	/** @type {const} */ ({
		panX: {
			keys: ["ArrowLeft", "ArrowRight"],
			description: "Pan all X axes",
		},
		panY: {
			keys: ["ArrowUp", "ArrowDown"],
			description: "Pan all Y axes",
		},
		zoomIn: {
			keys: ["+", "="],
			description: "Zoom in (X and Y)",
		},
		zoomOut: {
			keys: ["-", "_"],
			description: "Zoom out (X and Y)",
		},
		zoomXOnly: {
			keys: ["+", "-"],
			ctrl: true,
			description: "Zoom the X axes only",
		},
		fitAll: {
			keys: ["Home"],
			description: "Fit all axes to the data",
		},
		stackedFit: {
			keys: ["Home"],
			shift: true,
			description: "Stacked fit: each Y axis in its own slice",
		},
		/** Alt+Left is also the browser's Back; the handler claims it with preventDefault. */
		viewBack: {
			keys: ["ArrowLeft"],
			alt: true,
			description: "Previous view (zoom history)",
		},
		viewForward: {
			keys: ["ArrowRight"],
			alt: true,
			description: "Next view (zoom history)",
		},
		copyTooltip: {
			keys: ["c", "C"],
			ctrl: true,
			description: "Copy the crosshair tooltip data",
		},
		toggleStats: {
			keys: ["s", "S"],
			description: "Show statistics of the visible range",
		},
		clearPins: {
			keys: ["Escape"],
			description: "Clear the measurement cursors (click the plot to pin A, B)",
		},
		undo: {
			keys: ["z", "Z"],
			ctrl: true,
			description: "Undo",
		},
		redo: {
			keys: ["y", "Y"],
			ctrl: true,
			description: "Redo (also Ctrl+Shift+Z)",
		},
		openFile: {
			keys: ["o", "O"],
			ctrl: true,
			description: "Open a data file or a saved session",
		},
		saveSession: {
			keys: ["s", "S"],
			ctrl: true,
			description: "Save the session as a .webgraphy file",
		},
		/** Handled via the `paste` event Ctrl+V fires, which needs no clipboard permission. */
		pasteData: {
			keys: ["v", "V"],
			ctrl: true,
			description: "Import cells copied from a spreadsheet",
		},
		showShortcuts: {
			keys: ["?"],
			description: "Show keyboard shortcuts",
		},
		axisPanX: {
			keys: ["ArrowLeft", "ArrowRight"],
			description: "Pan the focused X axis",
		},
		axisPanY: {
			keys: ["ArrowUp", "ArrowDown"],
			description: "Pan the focused Y axis",
		},
		axisZoomIn: {
			keys: ["+", "="],
			description: "Zoom in on the focused axis",
		},
		axisZoomOut: {
			keys: ["-", "_"],
			description: "Zoom out of the focused axis",
		},
		axisAutoScale: {
			keys: ["a", "A"],
			description: "Auto-scale the focused axis",
		},
		axisRange: {
			keys: ["r", "R"],
			description: "Type an exact range for the focused axis",
		},
		axisRename: {
			keys: ["Enter"],
			description: "Rename the focused axis",
		},
		closeDialog: {
			keys: ["Escape"],
			description: "Close the dialog",
		},
		resizeSidebar: {
			keys: ["ArrowLeft", "ArrowRight"],
			description: "Widen / narrow the sidebar (Tab to its left edge)",
		},
		resetSidebar: {
			keys: ["Home"],
			description: "Reset the sidebar width (on its left edge)",
		},
	})
);

/** @typedef {keyof typeof SHORTCUTS} ShortcutId */

/** @type {readonly { title: string; ids: readonly ShortcutId[] }[]} */
export const SHORTCUT_GROUPS = [
	{
		title: "Chart",
		ids: [
			"panX",
			"panY",
			"zoomIn",
			"zoomOut",
			"zoomXOnly",
			"fitAll",
			"stackedFit",
			"viewBack",
			"viewForward",
			"copyTooltip",
			"toggleStats",
			"clearPins",
			"showShortcuts",
		],
	},
	{
		title: "Focused axis (Tab to an axis)",
		ids: [
			"axisPanX",
			"axisPanY",
			"axisZoomIn",
			"axisZoomOut",
			"axisAutoScale",
			"axisRange",
			"axisRename",
		],
	},
	{ title: "File", ids: ["openFile", "saveSession"] },
	{ title: "Edit", ids: ["undo", "redo", "pasteData"] },
	{ title: "Sidebar edge", ids: ["resizeSidebar", "resetSidebar"] },
	{ title: "Dialogs", ids: ["closeDialog"] },
];

/**
 * @param {Shortcut} shortcut
 * @param {string} key
 * @returns {boolean}
 */
export function hasKey(shortcut, key) {
	return shortcut.keys.includes(key);
}

/**
 * Allocation-free: also runs on the per-frame keyboard pan/zoom path.
 * @param {Shortcut} shortcut
 * @param {Set<string>} pressed
 * @returns {boolean}
 */
export function anyKeyPressed(shortcut, pressed) {
	const keys = shortcut.keys;
	for (let i = 0; i < keys.length; i++) {
		if (pressed.has(keys[i])) return true;
	}
	return false;
}

/** @type {Record<string, string>} */
const KEY_LABELS = {
	ArrowLeft: "←",
	ArrowRight: "→",
	ArrowUp: "↑",
	ArrowDown: "↓",
	Escape: "Esc",
};

/**
 * Display form: arrows as glyphs, letters upper-cased, case variants merged.
 * @param {Shortcut} shortcut
 * @returns {string[]}
 */
export function formatShortcutKeys(shortcut) {
	/** @type {string[]} */
	const out = [];
	for (const k of shortcut.keys) {
		const label = KEY_LABELS[k] ?? (k.length === 1 ? k.toUpperCase() : k);
		if (!out.includes(label)) out.push(label);
	}
	return out;
}

/**
 * Tooltip form of the first binding, e.g. "Shift+Home".
 * @param {Shortcut} shortcut
 * @returns {string}
 */
export function shortcutHint(shortcut) {
	const mods = `${shortcut.ctrl ? "Ctrl+" : ""}${shortcut.shift ? "Shift+" : ""}${shortcut.alt ? "Alt+" : ""}`;
	return mods + formatShortcutKeys(shortcut)[0];
}

/**
 * Keys typed into a form control belong to that control. Shared by every
 * window-level shortcut listener.
 * @param {EventTarget | null} target
 * @returns {boolean}
 */
export function isEditableTarget(target) {
	return (
		target instanceof HTMLInputElement ||
		target instanceof HTMLSelectElement ||
		target instanceof HTMLTextAreaElement
	);
}

// Popovers are only in the document while they are open.
const KEYBOARD_OWNERS = "dialog[open], [popover]";

/**
 * An open dialog or popover owns the keyboard: window-level chart shortcuts
 * stand down while one is on screen, so arrows and +/- reach it instead of
 * panning the chart behind it.
 * @param {Document} [doc]
 * @returns {boolean}
 */
export function overlayOwnsKeyboard(doc = document) {
	return doc.querySelector(KEYBOARD_OWNERS) !== null;
}

import { SHORTCUTS } from "../utils/shortcuts.js";
import { openDialog } from "./dialog.js";
import { el } from "./dom.js";
import { helpSection, keys, shortcutSections } from "./shortcutList.js";

/** @param {string} text */
const b = (text) => el("strong", null, text);
/** @param {string} text */
const code = (text) => el("code", null, text);

const chart = () => [
	[
		b("Wheel / drag:"),
		" Zoom / pan. Hold ",
		el("kbd", null, "Shift"),
		" to move all X axes together",
	],
	[b("Ctrl + drag:"), " Zoom to a box"],
	[
		b("Double-click, or Fit All:"),
		" Fit every axis to its data. ",
		b("Stacked Fit"),
		" gives each Y axis its own band",
	],
	[
		b("Zoom history:"),
		" ",
		keys(SHORTCUTS.viewBack),
		" / ",
		keys(SHORTCUTS.viewForward),
		" steps back / forward through earlier views",
	],
	[b("Hover:"), " Crosshair and tooltip snap to the nearest point"],
	[
		b("Click:"),
		" Pin cursor A, click again for B — the readout shows Δx, Δy and slope (ratio on log axes). ",
		keys(SHORTCUTS.clearPins),
		" clears them. ",
		keys(SHORTCUTS.toggleStats),
		" shows statistics of the visible range",
	],
	[b("Legend:"), " Click an entry to hide or show its series"],
	[b("Drop a file"), " anywhere to import it"],
];

const axes = () => [
	[b("Wheel / drag on an axis:"), " Zoom / pan only that axis"],
	[
		b("Double-click an axis:"),
		" Auto-scale it. On a Y axis, near the top or bottom fits the data into the upper or lower half",
	],
	[
		b("Exact range:"),
		" Right-click an axis, or press ",
		keys(SHORTCUTS.axisRange),
		" on the focused axis, to type its min and max",
	],
	[
		b("Rename an X axis:"),
		" Double-click its title, or press ",
		keys(SHORTCUTS.axisRename),
		" on the focused axis",
	],
];

const data = () => [
	[
		b("Import:"),
		" CSV, JSON or Excel, or paste spreadsheet cells (",
		keys(SHORTCUTS.pasteData),
		"). The import dialog sets the delimiter, decimal point, header row and column types",
	],
	[
		b("Column chips:"),
		" Click to plot a column; click a filled (plotted) chip again to remove its series",
	],
	[
		b("X axis:"),
		" Pick the X column per dataset; with several datasets, also pick which X axis (1–9) it uses",
	],
	[
		b("Calculated Columns:"),
		" Formulas over ",
		code("[Column Name]"),
		" — math, ",
		code("if"),
		", rolling windows, ",
		code("lag/diff"),
		", per-time-bucket averages, Kalman ",
		code("filter"),
		" and regressions (",
		code("linreg/polyreg/expreg/logreg/kde"),
		"). The dialog has a searchable function reference",
	],
];

const series = () => [
	[
		b("Rows:"),
		" Drag to reorder; pick a Y axis (share one, or New axis — up to 9), its side and grid, line style, markers and colour",
	],
	[
		b("Undo:"),
		" Deletes and edits can be undone (",
		keys(SHORTCUTS.undo),
		", or Undo in the toast)",
	],
];

const viewAndExport = () => [
	[
		b("Session & Export:"),
		" Save or open the whole workspace as a ",
		code(".webgraphy"),
		" session file; export the view as SVG or PNG or the visible data as CSV",
	],
	[
		b("Toolbar:"),
		" View the plotted values as a table (copy or export CSV), toggle grid, crosshair and legend, pick a theme",
	],
	[
		b("Dataset CSV:"),
		" The download icon on a dataset exports all its rows, calculated columns included",
	],
	[
		b("Storage:"),
		" Data and settings stay in this browser (IndexedDB) and are restored on the next visit. Usage is under ⋯ in the footer",
	],
	[
		b("Install as App:"),
		" WebGraphy is a PWA — install it from the browser for offline use",
	],
];

export const openHelp = () =>
	openDialog(() => ({
		title: "Help & Interactions",
		class: "dialog--wide",
		body: [
			helpSection("Chart", chart()),
			helpSection("Axes", axes()),
			helpSection("Data", data()),
			helpSection("Series", series()),
			helpSection("View & export", viewAndExport()),
			shortcutSections("Keyboard: "),
		],
	}));

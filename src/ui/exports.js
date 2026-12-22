// Getting things out: sessions, images and data, and the menu that offers them.

import {
	ClipboardCopy,
	FileSpreadsheet,
	FolderOpen,
	Grid3x3,
	ImageDown,
	Save,
	Spline,
} from "../icons/iconData.js";
import { graphStore } from "../store/graphStore.js";
import { notify } from "../store/notificationStore.js";
import { THEMES } from "../themes.js";
import { copyImageToClipboard } from "../utils/copyImage.js";
import { SHORTCUTS, shortcutHint } from "../utils/shortcuts.js";
import { el } from "./dom.js";
import { icon } from "./icon.js";
import { notifyFailure, openFiles } from "./imports.js";
import { once } from "./once.js";
import { loadThemeFonts, themeStore } from "./theme.js";

/** @import { ImageExportRequest } from "../services/export.js" */
/** @import { ExportTheme } from "../services/exportOptions.js" */
/** @import { MenuItem } from "./popover.js" */
/** @import { Shortcut } from "../utils/shortcuts.js" */

/** The plot as it is on screen. */
function plotSize() {
	const plot = document.querySelector(".plot-area");
	return { width: plot?.clientWidth ?? 0, height: plot?.clientHeight ?? 0 };
}

function plotContent() {
	const { datasets, series, xAxes, yAxes } = graphStore.getState();
	return { datasets, series, xAxes, yAxes };
}

/**
 * The drawing code for images, loaded on demand. Without a theme choice the
 * one saved with the export options applies (light by default).
 * @param {ExportTheme} [choice]
 */
async function loadExporter(choice) {
	const [exporter, { exportThemeName, loadExportOptions }] = await Promise.all([
		import("../services/export.js"),
		import("../services/exportOptions.js"),
	]);
	const name = exportThemeName(
		choice ?? loadExportOptions().theme,
		themeStore.getState().name,
	);
	return {
		exporter,
		theme: THEMES[name],
		// Measuring and embedding need the faces of the export theme, which are
		// not loaded yet when it is not the one on screen.
		loadFonts: () => loadThemeFonts(name),
	};
}

/**
 * @param {ImageExportRequest} request
 * @param {ExportTheme} [choice]
 */
async function saveImage(request, choice) {
	try {
		const { exporter, theme, loadFonts } = await loadExporter(choice);
		await exporter.exportImage(plotContent(), request, theme, loadFonts);
	} catch (error) {
		if (error instanceof Error && error.name === "CanvasSizeError")
			notify({ kind: "error", message: error.message });
		else notifyFailure("Image export failed", error);
	}
}

/**
 * The plot at its on-screen size, with the legend if that is shown.
 * @param {"svg" | "png"} format
 * @returns {ImageExportRequest}
 */
const asShown = (format) => ({
	format,
	...plotSize(),
	pixelRatio: devicePixelRatio,
	legend: graphStore.getState().legendVisible ? "auto" : null,
});

// Synchronous up to the clipboard write, which must happen inside the click;
// loading and drawing ride along as the item's pending promise.
const copyImage = () =>
	void copyImageToClipboard(async () => {
		const { exporter, theme, loadFonts } = await loadExporter();
		await loadFonts();
		return exporter.renderImage(plotContent(), asShown("png"), theme);
	});

const askImageOptions = once(async () => {
	const size = plotSize();
	const [{ openExportDialog }, { buildExportRequest }] = await Promise.all([
		import("./exportDialog.js"),
		import("../services/exportOptions.js"),
	]);
	openExportDialog(size, (options) =>
		saveImage(buildExportRequest(options, size), options.theme),
	);
});

async function exportVisibleData() {
	const { exportVisibleCsv } = await import("../services/csvExport.js");
	await exportVisibleCsv(plotContent());
}

export const saveSession = once(async () => {
	const session = await import("../services/session.js");
	await session.saveSession();
});

/** The key binding at the right of a menu item, as desktop menus show it.
 * @param {Shortcut} shortcut */
const binding = (shortcut) =>
	el(
		"span",
		{ class: "menu-shortcut", "aria-hidden": true },
		shortcutHint(shortcut),
	);

/** @returns {MenuItem[]} */
export const sessionItems = () => [
	{
		icon: icon(FolderOpen, 16),
		label: "Open session…",
		description: `Replaces the workspace with a saved .webgraphy session file (${shortcutHint(SHORTCUTS.openFile)} also opens data files)`,
		trailing: binding(SHORTCUTS.openFile),
		run: openFiles,
	},
	{
		icon: icon(Save, 16),
		label: "Save session…",
		description: `Saves all datasets, series and axes as one .webgraphy session file (${shortcutHint(SHORTCUTS.saveSession)})`,
		trailing: binding(SHORTCUTS.saveSession),
		run: saveSession,
	},
];

/** @returns {MenuItem[]} */
export const exportItems = () => [
	{
		icon: icon(ImageDown, 16),
		label: "Export image…",
		description: "Opens the export options: format, size, legend, title, theme",
		run: askImageOptions,
	},
	{
		icon: icon(Spline, 16),
		label: "Export as SVG (vector)",
		description: "Saves the chart at its on-screen size as a vector image",
		run: () => saveImage(asShown("svg")),
	},
	{
		icon: icon(Grid3x3, 16),
		label: "Export as PNG (pixel)",
		description: "Saves the chart at its on-screen size as a pixel image",
		run: () => saveImage(asShown("png")),
	},
	{
		icon: icon(ClipboardCopy, 16),
		label: "Copy chart as image",
		description:
			"Puts the chart at its on-screen size on the clipboard as a PNG, to paste into other apps",
		run: copyImage,
	},
	{
		icon: icon(FileSpreadsheet, 16),
		label: "Export visible data as CSV",
		description:
			"Saves every row in the visible range as a CSV file; several datasets download one file each",
		run: exportVisibleData,
	},
];

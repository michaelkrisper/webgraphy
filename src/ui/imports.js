// Everything that brings files in: the import buttons, dropping files on the
// window, pasting cells, and files opened with the installed app.

import {
	latestHistoryId,
	graphStore,
	withHistory,
} from "../store/graphStore.js";
import { notify } from "../store/notificationStore.js";
import { notifyUndoable } from "../store/undoToast.js";
import { chooseImportFiles } from "../utils/fileAccess.js";
import {
	defaultDelimiterFor,
	IMPORT_ACCEPT,
	importFileType,
	isTabularText,
	pastedDataFile,
	readTextHead,
} from "../utils/importFile.js";
import { buildSeriesForColumns, columnsToPlot } from "../utils/series.js";
import { isEditableTarget } from "../utils/shortcuts.js";
import {
	closeWorkbookInWorker,
	openWorkbookInWorker,
	previewSheetInWorker,
	sheetCsvInWorker,
} from "../workers/excelClient.js";
import {
	parseDataInWorker,
	previewJsonInWorker,
} from "../workers/parserClient.js";
import { dropHint } from "./dropHint.js";

/** @import { ParsedDataset } from "../services/persistence.js" */
/** @import { ImportSettings } from "../types/import.js" */

/** Columns plotted straight away; the rest of a wide file waits for a click. */
const AUTO_PLOT_COLUMNS = 4;
/** Matches the head + tail rows the import dialog's preview table shows. */
const JSON_PREVIEW_ROWS = 50;

/**
 * An opened file, ready for the import dialog.
 * @typedef {object} Source
 * @property {string} name
 * @property {"csv" | "json" | "excel"} type
 * @property {string} preview
 * @property {boolean} previewTruncated `preview` holds only the start of the data
 * @property {string} [previewTail] its last lines then, if known
 * @property {string} [defaultDelimiter] instead of detecting it, e.g. for .tsv
 * @property {string[]} [sheets]
 * @property {string} [selectedSheet]
 * @property {(sheet: string) => Promise<Pick<Source, "preview" | "previewTruncated" | "previewTail">>} [previewSheet]
 * @property {(settings: ImportSettings, sheet?: string) => Promise<ParsedDataset[]>} parse
 * @property {() => void} [release]
 */

/** @param {unknown} error */
const messageOf = (error) =>
	error instanceof Error ? error.message : String(error);

/** @param {string} what @param {unknown} error */
export const notifyFailure = (what, error) =>
	notify({ kind: "error", message: `${what}: ${messageOf(error)}` });

/** A held key or a double click must not open a second file picker. */
let choosing = false;

/** Lets the user choose files or a session and imports them. */
export async function openFiles() {
	if (choosing) return;
	choosing = true;
	try {
		const files = await chooseImportFiles();
		if (files) void importFiles(files);
	} catch (error) {
		notifyFailure("Could not open the file", error);
	} finally {
		choosing = false;
	}
}

/** @type {File[]} */
const queue = [];
let working = false;

/**
 * Imports the files one after another; those added meanwhile wait their turn.
 * @param {ArrayLike<File>} files
 */
export async function importFiles(files) {
	const added = Array.from(files);
	queue.push(...added);
	if (added.length > 1) {
		notify({
			kind: "info",
			message: `${added.length} files will be imported one after another`,
		});
	}
	if (working) return;
	working = true;
	try {
		for (let file = queue.shift(); file; file = queue.shift())
			await importFile(file);
	} finally {
		working = false;
	}
}

/** @param {File} file */
async function importFile(file) {
	const type = importFileType(file.name);
	if (type === "session") {
		// Replaces the workspace instead of adding to it, and asks first.
		try {
			const { openSession } = await import("../services/session.js");
			await openSession(file);
		} catch (error) {
			notifyFailure(`Could not open session "${file.name}"`, error);
		}
		return;
	}
	/** @type {Source | undefined} */
	let source;
	try {
		if (!type) {
			throw new Error(
				`unsupported file type. Supported: ${IMPORT_ACCEPT.split(",").join(", ")}`,
			);
		}
		source = await openSource(file, type);
		const { openImportDialog } = await import("./importDialog.js");
		await openImportDialog(source, addToWorkspace);
	} catch (error) {
		notifyFailure(`Could not open "${file.name}"`, error);
	} finally {
		source?.release?.();
	}
}

/**
 * @param {File} file
 * @param {Source["type"]} type
 * @returns {Promise<Source>}
 */
async function openSource(file, type) {
	const { name } = file;
	/** @type {Source["parse"]} */
	const parse = (settings) => parseDataInWorker(file, type, settings);
	if (type === "json") {
		const head = await previewJsonInWorker(file, JSON_PREVIEW_ROWS);
		return { name, type, ...head, parse };
	}
	if (type === "csv") {
		const { text, truncated, tail } = await readTextHead(file);
		return {
			name,
			type,
			preview: text,
			previewTruncated: truncated,
			previewTail: tail,
			defaultDelimiter: defaultDelimiterFor(name),
			parse,
		};
	}
	const book = await openWorkbookInWorker(file);
	const { bookId } = book;
	if (bookId === undefined) throw new Error("the workbook is not loaded");
	/** @param {typeof book} result */
	const previewOf = (result) => ({
		preview: result.preview ?? "",
		previewTruncated: !!result.previewTruncated,
		previewTail: result.previewTail,
	});
	return {
		name,
		type,
		...previewOf(book),
		sheets: book.sheets,
		selectedSheet: book.selectedSheet,
		previewSheet: async (sheet) =>
			previewOf(await previewSheetInWorker(bookId, sheet)),
		parse: async (settings, sheet = "") => {
			const csv = await sheetCsvInWorker(bookId, sheet);
			const sheetFile = new File([csv], name, { type: "text/csv" });
			return parseDataInWorker(sheetFile, "csv", settings);
		},
		release: () => void closeWorkbookInWorker(bookId).catch(() => {}),
	};
}

/**
 * Adds the datasets as one undoable step and says what was added.
 * @param {string} fileName
 * @param {ParsedDataset[]} incoming
 */
function addToWorkspace(fileName, incoming) {
	const before = latestHistoryId();
	const { replacedDemo, plotted, plottable } = withHistory(
		`import '${fileName}'`,
		() => ({ replacedDemo: removeDemoData(), ...addDatasets(incoming) }),
	);
	const rows = incoming
		.reduce((n, dataset) => n + dataset.rowCount, 0)
		.toLocaleString();
	let message = `Imported "${fileName}" as ${incoming.length} datasets (${rows} rows)`;
	if (incoming.length === 1) {
		message = `Imported "${fileName}": ${rows} rows, ${incoming[0].columns.length} columns`;
		if (plotted < plottable)
			message += `. Plotted ${plotted} of ${plottable} columns. Click a column to add more.`;
	}
	notify({ kind: "success", message });
	if (replacedDemo) notifyUndoable("Replaced the demo data", before);
}

/**
 * A workspace holding nothing but demo data makes way for the first import,
 * so the user's data starts on X axis 1 with fresh axes instead of beside it.
 */
function removeDemoData() {
	const { datasets, removeDataset } = graphStore.getState();
	if (datasets.length === 0 || !datasets.every((d) => d.demo)) return false;
	for (const d of datasets) removeDataset(d.id);
	return true;
}

/** @param {ParsedDataset[]} incoming */
function addDatasets(incoming) {
	for (const dataset of incoming) graphStore.getState().addDataset(dataset);
	if (incoming.length > 1) return { plotted: 0, plottable: 0 };
	const [dataset] = incoming;
	const { series, yAxes, addSeries } = graphStore.getState();
	const added = buildSeriesForColumns(
		dataset,
		columnsToPlot(dataset, AUTO_PLOT_COLUMNS),
		series,
		yAxes,
	);
	for (const s of added) addSeries(s);
	const isPlottable = (/** @type {string} */ c) => c !== dataset.xAxisColumn;
	const plottable = dataset.columns.filter(isPlottable).length;
	return { plotted: added.length, plottable };
}

/**
 * Listening for the event that Ctrl+V fires, rather than reading the
 * clipboard, avoids the browser's permission prompt.
 * @param {ClipboardEvent} event
 */
function onPaste(event) {
	// Form fields keep their native paste; a dialog is no place for a file.
	if (isEditableTarget(event.target) || dialogOpen()) return;
	const text = event.clipboardData?.getData("text/plain") ?? "";
	if (!text.trim()) return;
	event.preventDefault();
	if (isTabularText(text)) {
		void importFiles([pastedDataFile(text)]);
		return;
	}
	notify({
		kind: "info",
		message:
			"Clipboard text is not a table — copy at least two rows of cells from a spreadsheet to import them.",
	});
}

const dialogOpen = () => document.querySelector("dialog[open]") !== null;

/** Files dropped anywhere go into the import queue. Unhandled, the browser
 * would open a file dropped beside the plot in place of the app. */
function acceptDrops() {
	// dragenter and dragleave fire for every element crossed on the way; the
	// depth tells leaving the window apart from moving between children.
	let depth = 0;
	/** @param {DragEvent} event */
	const declined = (event) => isEditableTarget(event.target) || dialogOpen();
	/** @type {Record<string, (event: DragEvent) => void>} */
	const handlers = {
		dragenter: (event) => {
			depth++;
			dropHint(!declined(event));
		},
		dragover: (event) => {
			// Cancelling is what permits a drop at all; "none" turns a declined
			// spot into a no-drop cursor instead of the browser opening the file.
			event.preventDefault();
			const no = declined(event);
			if (event.dataTransfer) event.dataTransfer.dropEffect = no ? "none" : "copy";
			dropHint(!no);
		},
		dragleave: () => {
			depth = Math.max(0, depth - 1);
			if (depth === 0) dropHint(false);
		},
		drop: (event) => {
			event.preventDefault();
			depth = 0;
			dropHint(false);
			const files = event.dataTransfer?.files;
			if (files?.length && !declined(event)) void importFiles(files);
		},
	};
	for (const [type, handle] of Object.entries(handlers)) {
		addEventListener(type, (event) => {
			const drag = /** @type {DragEvent} */ (event);
			// Dragged text keeps its native behaviour.
			if (drag.dataTransfer?.types.includes("Files")) handle(drag);
		});
	}
}

/** Files the system opened with the installed app (Chromium only). */
function acceptLaunches() {
	/** @type {{ launchQueue?: { setConsumer: (consumer: (params: { files?: readonly FileSystemFileHandle[] }) => void) => void } }} */
	const { launchQueue } = /** @type {any} */ (window);
	launchQueue?.setConsumer(async ({ files }) => {
		if (!files?.length) return;
		try {
			await importFiles(await Promise.all(files.map((f) => f.getFile())));
		} catch (error) {
			notifyFailure("Could not open the launched file", error);
		}
	});
}

export function acceptFiles() {
	addEventListener("paste", onPaste);
	acceptDrops();
	acceptLaunches();
}

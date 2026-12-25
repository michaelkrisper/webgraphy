// Reads workbooks. One is open at a time and stays here until it is closed, so
// that switching sheets does not read the file again.

import { PREVIEW_TAIL_LENGTH } from "../utils/importFile.js";
/** @import { SheetCsv } from "../utils/spreadsheet/sheetRows.js" */
import { openWorkbook } from "../utils/spreadsheet/workbook.js";
/** @import { SheetSource } from "../utils/spreadsheet/workbook.js" */
import { serve } from "./calls.js";

/**
 * A workbook stays in memory unpacked as CSV, which is several times the file
 * size; refuse early instead of letting the worker run the tab out of memory.
 */
export const MAX_WORKBOOK_BYTES = 100 * 1024 * 1024;
export const PREVIEW_ROWS = 500;

/** @type {SheetSource | undefined} */
let book;
/** The sheets read so far. @type {Map<string, Promise<SheetCsv>>} */
const sheets = new Map();

export function closeBook() {
	book = undefined;
	sheets.clear();
}

/** @param {File} file */
export async function openBook(file) {
	closeBook();
	if (file.size > MAX_WORKBOOK_BYTES) {
		/** @param {number} bytes */
		const mb = (bytes) => Math.round(bytes / (1024 * 1024));
		throw new Error(
			`The file is too large (${mb(file.size)} MB); spreadsheets up to ${mb(MAX_WORKBOOK_BYTES)} MB are supported. Save the sheet as CSV and import that instead.`,
		);
	}
	book = await openWorkbook(new Uint8Array(await file.arrayBuffer()));
	const { names } = book;
	if (names.length === 0) throw new Error("The workbook has no sheets.");
	return { sheets: names, ...(await previewSheet(names[0])) };
}

/** @param {string} name */
async function readSheet(name) {
	if (!book)
		throw new Error(
			"The workbook is no longer loaded. Please import the file again.",
		);
	const index = book.names.indexOf(name);
	if (index < 0) throw new Error(`Sheet "${name}" not found in the workbook.`);
	const sheet =
		sheets.get(name) ?? book.read(index).then((rows) => rows.toCsv(PREVIEW_ROWS));
	sheets.set(name, sheet);
	return sheet;
}

/** @param {string} name */
export async function previewSheet(name) {
	const { csv, headEnd } = await readSheet(name);
	const previewTruncated = headEnd < csv.length;
	const end = previewTruncated ? csv.slice(-PREVIEW_TAIL_LENGTH) : "";
	return {
		preview: csv.slice(0, headEnd),
		previewTruncated,
		previewTail: end.slice(end.indexOf("\n") + 1),
	};
}

/**
 * As a Blob, which goes to the page and on to the parser without being copied.
 * @param {string} name
 */
export async function sheetCsv(name) {
	return new Blob([(await readSheet(name)).csv], { type: "text/csv" });
}

const functions = { openBook, previewSheet, sheetCsv, closeBook };
serve(functions);

/** @typedef {typeof functions} ExcelFunctions */

/** @import { SheetCsv } from "../utils/spreadsheet/sheetRows.js" */
import { PREVIEW_TAIL_LENGTH } from "../utils/importFile.js";
import { openWorkbook } from "../utils/spreadsheet/workbook.js";
/** @import { SheetSource } from "../utils/spreadsheet/workbook.js" */

/**
 * @typedef {(
 *   | { id: number; action: "open"; file: File }
 *   | { id: number; action: "preview"; bookId: number; sheetName: string }
 *   | { id: number; action: "csv"; bookId: number; sheetName: string }
 *   | { id: number; action: "close"; bookId: number }
 * )} ExcelWorkerRequest
 */

/**
 * @typedef {object} ExcelWorkerResponse
 * @property {number} id
 * @property {"success" | "error"} type
 * @property {number} [bookId] Handle of the workbook kept parsed in the worker until `close`.
 * @property {string[]} [sheets]
 * @property {string} [selectedSheet]
 * @property {string} [preview]
 * @property {boolean} [previewTruncated]
 * @property {string} [previewTail] the last lines, if the preview lacks them
 * @property {Blob} [csv]
 * @property {string} [error]
 */

/**
 * A workbook stays in memory unpacked as CSV, which is several times the file
 * size; refuse early instead of letting the worker run the tab out of memory.
 */
export const MAX_WORKBOOK_BYTES = 100 * 1024 * 1024;
export const PREVIEW_ROWS = 500;

/**
 * @typedef {object} OpenBook
 * @property {SheetSource} source
 * @property {Map<number, Promise<SheetCsv>>} sheets Sheets read so far, by index.
 */

// Kept per pending import and reused for every sheet switch and the final CSV
// export, instead of reading the file again each time.
/** @type {Map<number, OpenBook>} */
const books = new Map();
let nextBookId = 1;

/**
 * @param {number} bookId
 * @param {string} sheetName
 * @returns {Promise<SheetCsv>}
 */
function readSheet(bookId, sheetName) {
	const book = books.get(bookId);
	if (!book) {
		throw new Error(
			"The workbook is no longer loaded. Please import the file again.",
		);
	}
	const index = book.source.names.indexOf(sheetName);
	if (index < 0) {
		throw new Error(`Sheet "${sheetName}" not found in the workbook.`);
	}
	let sheet = book.sheets.get(index);
	if (!sheet) {
		sheet = book.source.read(index).then((rows) => rows.toCsv(PREVIEW_ROWS));
		book.sheets.set(index, sheet);
	}
	return sheet;
}

/**
 * @param {number} bookId
 * @param {string} sheetName
 */
async function sheetPreview(bookId, sheetName) {
	const { csv, headEnd } = await readSheet(bookId, sheetName);
	const end = headEnd < csv.length ? csv.slice(-PREVIEW_TAIL_LENGTH) : "";
	return {
		selectedSheet: sheetName,
		preview: csv.slice(0, headEnd),
		previewTruncated: headEnd < csv.length,
		previewTail: end.slice(end.indexOf("\n") + 1),
	};
}

/**
 * @param {ExcelWorkerRequest} req
 * @returns {Promise<Omit<ExcelWorkerResponse, "id" | "type">>}
 */
async function handle(req) {
	switch (req.action) {
		case "open": {
			const { file } = req;
			if (file.size > MAX_WORKBOOK_BYTES) {
				/** @param {number} n */
				const mb = (n) => Math.round(n / (1024 * 1024));
				throw new Error(
					`The file is too large (${mb(file.size)} MB); spreadsheets up to ${mb(MAX_WORKBOOK_BYTES)} MB are supported. Save the sheet as CSV and import that instead.`,
				);
			}
			const source = await openWorkbook(new Uint8Array(await file.arrayBuffer()));
			const sheets = source.names;
			if (sheets.length === 0) throw new Error("The workbook has no sheets.");
			const bookId = nextBookId++;
			books.set(bookId, { source, sheets: new Map() });
			try {
				return { bookId, sheets, ...(await sheetPreview(bookId, sheets[0])) };
			} catch (err) {
				books.delete(bookId);
				throw err;
			}
		}
		case "preview":
			return sheetPreview(req.bookId, req.sheetName);
		case "csv": {
			const { csv } = await readSheet(req.bookId, req.sheetName);
			// A Blob crosses to the main thread (and on to the parser worker) by
			// reference instead of as a copied string.
			return { csv: new Blob([csv], { type: "text/csv" }) };
		}
		case "close":
			books.delete(req.bookId);
			return {};
		default:
			throw new Error(
				`Unknown excel worker action: ${/** @type {{ action?: unknown }} */ (req).action}`,
			);
	}
}

/**
 * Always resolves with a reply, so no request is ever left pending.
 * @param {ExcelWorkerRequest} req
 * @returns {Promise<ExcelWorkerResponse>}
 */
export async function handleExcelRequest(req) {
	try {
		return { id: req.id, type: "success", ...(await handle(req)) };
	} catch (err) {
		return {
			id: req.id,
			type: "error",
			error: err instanceof Error ? err.message : String(err),
		};
	}
}

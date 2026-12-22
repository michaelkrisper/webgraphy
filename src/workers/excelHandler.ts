import type { SheetCsv } from "../utils/spreadsheet/sheetRows.js";
import {
	openWorkbook,
	type SheetSource,
} from "../utils/spreadsheet/workbook.js";

export type ExcelWorkerRequest =
	| { id: number; action: "open"; file: File }
	| { id: number; action: "preview"; bookId: number; sheetName: string }
	| { id: number; action: "csv"; bookId: number; sheetName: string }
	| { id: number; action: "close"; bookId: number };

export interface ExcelWorkerResponse {
	id: number;
	type: "success" | "error";
	/** Handle of the workbook kept parsed in the worker until `close`. */
	bookId?: number;
	sheets?: string[];
	selectedSheet?: string;
	preview?: string;
	previewTruncated?: boolean;
	csv?: Blob;
	error?: string;
}

/**
 * A workbook stays in memory unpacked as CSV, which is several times the file
 * size; refuse early instead of letting the worker run the tab out of memory.
 */
export const MAX_WORKBOOK_BYTES = 100 * 1024 * 1024;
export const PREVIEW_ROWS = 500;

interface OpenBook {
	source: SheetSource;
	/** Sheets read so far, by index. */
	sheets: Map<number, Promise<SheetCsv>>;
}

// Kept per pending import and reused for every sheet switch and the final CSV
// export, instead of reading the file again each time.
const books = new Map<number, OpenBook>();
let nextBookId = 1;

function readSheet(bookId: number, sheetName: string): Promise<SheetCsv> {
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

async function sheetPreview(bookId: number, sheetName: string) {
	const { csv, headEnd } = await readSheet(bookId, sheetName);
	return {
		selectedSheet: sheetName,
		preview: csv.slice(0, headEnd),
		previewTruncated: headEnd < csv.length,
	};
}

async function handle(
	req: ExcelWorkerRequest,
): Promise<Omit<ExcelWorkerResponse, "id" | "type">> {
	switch (req.action) {
		case "open": {
			const { file } = req;
			if (file.size > MAX_WORKBOOK_BYTES) {
				const mb = (n: number) => Math.round(n / (1024 * 1024));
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
				`Unknown excel worker action: ${(req as { action?: unknown }).action}`,
			);
	}
}

/** Always resolves with a reply, so no request is ever left pending. */
export async function handleExcelRequest(
	req: ExcelWorkerRequest,
): Promise<ExcelWorkerResponse> {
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

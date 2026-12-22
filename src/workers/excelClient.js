/**
 * @import {
 *   ExcelWorkerRequest,
 *   ExcelWorkerResponse,
 * } from "./excel.worker.js"
 */
import { WorkerClient } from "./WorkerClient.js";

/**
 * @typedef {Omit<ExcelWorkerResponse, "id" | "type" | "error">} ExcelResult
 */

/**
 * @type {WorkerClient<ExcelWorkerRequest, ExcelWorkerResponse, ExcelResult>}
 */
const client = new WorkerClient(
	() =>
		new Worker(new URL("./excel.worker.js", import.meta.url), { type: "module" }),
	(data, resolve, reject) => {
		const { id, type, error, ...rest } = data;
		void id;
		if (type === "success") resolve(rest);
		else reject(new Error(error ?? "Excel worker error"));
	},
);

/**
 * Parses the workbook in the worker, which keeps it until `closeWorkbookInWorker`.
 * @param {File} file
 * @returns {Promise<ExcelResult>}
 */
export function openWorkbookInWorker(file) {
	return client.request((id) => ({ id, action: "open", file }));
}

/**
 * @param {number} bookId
 * @param {string} sheetName
 * @returns {Promise<ExcelResult>}
 */
export function previewSheetInWorker(bookId, sheetName) {
	return client.request((id) => ({ id, action: "preview", bookId, sheetName }));
}

/**
 * @param {number} bookId
 * @param {string} sheetName
 * @returns {Promise<Blob>}
 */
export async function sheetCsvInWorker(bookId, sheetName) {
	const { csv } = await client.request((id) => ({
		id,
		action: "csv",
		bookId,
		sheetName,
	}));
	if (!csv) throw new Error("Excel worker returned no CSV");
	return csv;
}

/**
 * @param {number} bookId
 * @returns {Promise<void>}
 */
export async function closeWorkbookInWorker(bookId) {
	await client.request((id) => ({ id, action: "close", bookId }));
}

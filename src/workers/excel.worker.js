/// <reference lib="webworker" />

import { handleExcelRequest } from "./excelHandler.js";
/** @import { ExcelWorkerRequest } from "./excelHandler.js" */

/** @typedef {import("./excelHandler.js").ExcelWorkerRequest} ExcelWorkerRequest */
/** @typedef {import("./excelHandler.js").ExcelWorkerResponse} ExcelWorkerResponse */

self.onmessage = async (/** @type {MessageEvent<ExcelWorkerRequest>} */ ev) => {
	/** @type {DedicatedWorkerGlobalScope} */ (self).postMessage(
		await handleExcelRequest(ev.data),
	);
};

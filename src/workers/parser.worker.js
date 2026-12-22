/// <reference lib="webworker" />

/** @import { ParsedDataset } from "../services/persistence.js" */
import { parseData } from "../utils/data-parser.js";
/** @import { ParseSettings } from "../utils/parser-types.js" */
import { previewJSON } from "../utils/json-parser.js";

/**
 * @typedef {object} ParserRequest
 * @property {number} id
 * @property {File} file
 * @property {string} type
 * @property {ParseSettings} [settings]
 * @property {number} [previewRows] Only build the import-dialog preview (JSON must be parsed whole).
 */

/**
 * @typedef {object} ParserResponse
 * @property {number} id
 * @property {"success" | "error"} type
 * @property {ParsedDataset[]} [datasets]
 * @property {string} [preview]
 * @property {boolean} [previewTruncated]
 * @property {string} [error]
 */

/**
 * @param {ParsedDataset[]} datasets
 * @returns {ArrayBuffer[]}
 */
function collectTransferables(datasets) {
	/** @type {ArrayBuffer[]} */
	const buffers = [];
	for (const ds of datasets) {
		for (const col of ds.data) {
			buffers.push(/** @type {ArrayBuffer} */ (col.data.buffer));
		}
	}
	return buffers;
}

self.onmessage = async (/** @type {MessageEvent<ParserRequest>} */ ev) => {
	const { id, file, type, settings, previewRows } = ev.data;
	try {
		if (previewRows !== undefined) {
			if (type !== "json") throw new Error(`No worker preview for type: ${type}`);
			const preview = await previewJSON(file, previewRows);
			/** @type {ParserResponse} */
			const response = { id, type: "success", ...preview };
			/** @type {DedicatedWorkerGlobalScope} */ (self).postMessage(response);
			return;
		}
		const datasets = await parseData(file, type, settings);
		const transferables = collectTransferables(datasets);
		/** @type {ParserResponse} */
		const response = { id, type: "success", datasets };
		/** @type {DedicatedWorkerGlobalScope} */ (self).postMessage(
			response,
			transferables,
		);
	} catch (err) {
		/** @type {ParserResponse} */
		const response = {
			id,
			type: "error",
			error: err instanceof Error ? err.message : String(err),
		};
		/** @type {DedicatedWorkerGlobalScope} */ (self).postMessage(response);
	}
};

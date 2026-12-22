/** @import { ParsedDataset } from "../services/persistence.js" */
/** @import { ParseSettings } from "../utils/parser-types.js" */
/** @import { ParserRequest, ParserResponse } from "./parser.worker.js" */
import { WorkerClient } from "./WorkerClient.js";

/** @type {WorkerClient<ParserRequest, ParserResponse, ParserResponse>} */
const client = new WorkerClient(
	() =>
		new Worker(new URL("./parser.worker.js", import.meta.url), {
			type: "module",
		}),
	(data, resolve, reject) => {
		if (data.type === "success") resolve(data);
		else reject(new Error(data.error ?? "Parser worker error"));
	},
);

/**
 * @param {File} file
 * @param {string} type
 * @param {ParseSettings} [settings]
 * @returns {Promise<ParsedDataset[]>}
 */
export async function parseDataInWorker(file, type, settings) {
	const { datasets } = await client.request((id) => ({
		id,
		file,
		type,
		settings,
	}));
	if (!datasets) throw new Error("Parser worker error");
	return datasets;
}

/**
 * Parses a JSON file in the worker and returns its first `maxRows` records.
 * @param {File} file
 * @param {number} maxRows
 * @returns {Promise<{ preview: string; previewTruncated: boolean }>}
 */
export async function previewJsonInWorker(file, maxRows) {
	const res = await client.request((id) => ({
		id,
		file,
		type: "json",
		previewRows: maxRows,
	}));
	return {
		preview: res.preview ?? "",
		previewTruncated: !!res.previewTruncated,
	};
}

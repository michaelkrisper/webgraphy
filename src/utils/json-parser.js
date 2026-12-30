import { secureJSONParse } from "./json.js";
/** @import { ParseSettings } from "./parser-types.js" */
import { openColumns, parsedColumns, parseValue } from "./value-parser.js";

/**
 * @param {Blob} file
 * @returns {Promise<unknown>}
 */
async function readJSON(file) {
	const text = await file.text();
	try {
		// secureJSONParse strips __proto__/constructor keys to prevent prototype pollution.
		return secureJSONParse(text);
	} catch (error) {
		throw new Error(
			"Invalid JSON format: " +
				(error instanceof Error ? error.message : String(error)),
			{ cause: error },
		);
	}
}

/**
 * The first `maxRows` records re-serialised for the import dialog, so the
 * main thread never has to read or parse the whole file.
 * @param {Blob} file
 * @param {number} maxRows
 * @returns {Promise<{ preview: string; previewTruncated: boolean }>}
 */
export async function previewJSON(file, maxRows) {
	const raw = await readJSON(file);
	const rows = Array.isArray(raw) ? raw : [raw];
	return {
		preview: JSON.stringify(rows.slice(0, maxRows)),
		previewTruncated: rows.length > maxRows,
	};
}

/**
 * @param {File} file
 * @param {ParseSettings} [settings]
 */
export async function parseJSON(file, settings) {
	const { decimalPoint = ".", columnConfigs = [] } = settings || {};

	const raw = await readJSON(file);

	if (!Array.isArray(raw) || raw.length === 0)
		throw new Error("Invalid JSON format: Expected a non-empty array of objects");

	const headers = Object.keys(raw[0]);
	const columns = openColumns(headers, columnConfigs, raw.length);
	const isComma = decimalPoint === ",";
	for (const [i, row] of raw.entries()) {
		for (const { index, config, values, categories } of columns)
			values[i] = parseValue(
				String(row[headers[index]] ?? ""),
				config,
				isComma,
				categories,
			);
	}
	return parsedColumns(columns, raw.length);
}

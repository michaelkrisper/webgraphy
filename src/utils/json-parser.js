import { secureJSONParse } from "./json.js";
/** @import { ParseSettings, ColumnConfigEntry } from "./parser-types.js" */
import { parseValue } from "./value-parser.js";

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

	const allHeaders = Object.keys(raw[0]);
	const rowCount = raw.length;

	/** @type {Map<number, ColumnConfigEntry>} */
	const configMap = new Map();
	for (let i = 0; i < columnConfigs.length; i++) {
		configMap.set(columnConfigs[i].index, columnConfigs[i]);
	}

	const configsByIndex = new Array(allHeaders.length);
	for (let j = 0; j < allHeaders.length; j++) {
		configsByIndex[j] = configMap.get(j);
	}

	/** @type {number[]} */
	const activeCols = [];
	/** @type {string[]} */
	const finalHeaders = [];
	for (let j = 0; j < allHeaders.length; j++) {
		if (configsByIndex[j]?.type !== "ignore") {
			activeCols.push(j);
			finalHeaders.push(configsByIndex[j]?.name || allHeaders[j]);
		}
	}
	const numActive = activeCols.length;

	// Column-major: data[col][row]. Lets us hand Float64Array slices to WebGL without per-row copies.
	/** @type {Float64Array[]} */
	const data = new Array(numActive);
	for (let k = 0; k < numActive; k++) {
		data[k] = new Float64Array(rowCount);
	}

	const categoricalMaps = new Array(numActive)
		.fill(null)
		.map(() => /** @type {Map<string, number>} */ (new Map()));
	const isComma = decimalPoint === ",";

	for (let i = 0; i < rowCount; i++) {
		const row = raw[i];

		for (let k = 0; k < numActive; k++) {
			const j = activeCols[k];
			const header = allHeaders[j];
			const config = configsByIndex[j];

			const val = row[header];
			const valStr = val === undefined || val === null ? "" : String(val);
			data[k][i] = parseValue(valStr, config, isComma, categoricalMaps[k]);
		}
	}

	return {
		columns: finalHeaders,
		rowCount: rowCount,
		data: data,
		categoricalMaps,
	};
}

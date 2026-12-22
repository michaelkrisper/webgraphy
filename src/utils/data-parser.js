// Data Parser (v0.5.0 - Main Thread)

/** @import { DataColumn, ParsedDataset } from "../services/persistence.js" */
import { processRawColumn } from "./data-processing.js";

import { parseCSV, splitCSVLine } from "./csv-parser.js";
import { parseJSON } from "./json-parser.js";
/** @import { ParseSettings, ColumnConfigEntry } from "./parser-types.js" */

export { splitCSVLine };

/**
 * @typedef {object} DataGroup
 * @property {string} name
 * @property {number[] | null} rowIdxs
 */

/**
 * @param {string[]} allColumns
 * @param {Float64Array[]} allData
 * @param {number} totalRows
 * @param {Map<string, number>[]} categoricalMaps
 * @param {Map<string, ColumnConfigEntry>} configByName
 * @param {string[]} splitColNames
 * @returns {{ groups: DataGroup[]; splitColIdxSet: Set<number> }}
 */
function groupDataRows(
	allColumns,
	allData,
	totalRows,
	categoricalMaps,
	configByName,
	splitColNames,
) {
	// Group row indices by combined values across all split columns. Each
	// active split column must be categorical and present in active columns.
	/** @type {number[]} */
	const splitColIdxs = [];
	/** @type {Set<number>} */
	const splitColIdxSet = new Set();
	for (const name of splitColNames) {
		const idx = allColumns.indexOf(name);
		const cfg = configByName.get(name);
		if (idx >= 0 && cfg?.type === "categorical") {
			splitColIdxs.push(idx);
			splitColIdxSet.add(idx);
		}
	}
	const doSplit = splitColIdxs.length > 0;

	// rowIdxs === null means "identity mapping" — every row index maps to itself.
	// Keeps the non-split fast path from allocating a redundant index array.
	/** @type {DataGroup[]} */
	const groups = [];
	if (doSplit) {
		const valueToNames = splitColIdxs.map((idx) => {
			/** @type {Map<number, string>} */
			const m = new Map();
			categoricalMaps[idx].forEach((id, key) => {
				m.set(id, key);
			});
			return m;
		});
		/** @type {Map<string, { name: string; rowIdxs: number[] }>} */
		const groupByKey = new Map();
		for (let r = 0; r < totalRows; r++) {
			let key = "";
			let name = "";
			for (let s = 0; s < splitColIdxs.length; s++) {
				const v = allData[splitColIdxs[s]][r];
				const label = valueToNames[s].get(v) ?? String(v);
				if (s > 0) {
					key += "\0";
					name += " / ";
				}
				key += String(v);
				name += label;
			}
			let g = groupByKey.get(key);
			if (!g) {
				g = { name, rowIdxs: [] };
				groupByKey.set(key, g);
			}
			g.rowIdxs.push(r);
		}
		groupByKey.forEach((g) => {
			groups.push(g);
		});
		groups.sort((a, b) => a.name.localeCompare(b.name));
	} else {
		groups.push({ name: "", rowIdxs: null });
	}

	return { groups, splitColIdxSet };
}

/**
 * @param {DataGroup[]} groups
 * @param {File} file
 * @param {string[]} allColumns
 * @param {Float64Array[]} allData
 * @param {number} totalRows
 * @param {Map<string, number>[]} categoricalMaps
 * @param {Map<string, ColumnConfigEntry>} configByName
 * @param {Set<number>} splitColIdxSet
 * @param {ParseSettings} [settings]
 * @returns {ParsedDataset[]}
 */
function buildDatasets(
	groups,
	file,
	allColumns,
	allData,
	totalRows,
	categoricalMaps,
	configByName,
	splitColIdxSet,
	settings,
) {
	const doSplit = splitColIdxSet.size > 0;
	// Output columns exclude the split columns themselves
	/** @type {number[]} */
	const outputColIdxs = [];
	/** @type {string[]} */
	const outputColumns = [];
	for (let i = 0; i < allColumns.length; i++) {
		if (doSplit && splitColIdxSet.has(i)) continue;
		outputColIdxs.push(i);
		outputColumns.push(allColumns[i]);
	}

	const datasets = groups.map((group) => {
		const rowIdxs = group.rowIdxs;
		const groupRowCount = rowIdxs === null ? totalRows : rowIdxs.length;
		const colCount = outputColIdxs.length;
		const relativeData = new Array(colCount);
		for (let j = 0; j < colCount; j++) {
			const src = allData[outputColIdxs[j]];
			if (rowIdxs === null) {
				// Identity mapping — processRawColumn doesn't mutate src.
				relativeData[j] = processRawColumn(src);
			} else {
				const gathered = new Float64Array(groupRowCount);
				for (let r = 0; r < groupRowCount; r++) gathered[r] = src[rowIdxs[r]];
				relativeData[j] = processRawColumn(gathered);
			}
		}

		const baseName = group.name ? `${file.name} (${group.name})` : file.name;
		return {
			id: crypto.randomUUID(),
			name: baseName,
			columns: outputColumns,
			rowCount: groupRowCount,
			xAxisColumn: settings?.xAxisColumn,
			data: outputColumns.map((colName, colIdx) => {
				const config = configByName.get(colName);
				const isDate =
					config?.type === "date" ||
					(!config?.type &&
						(colIdx === 0 ||
							colName.toLowerCase().includes("time") ||
							colName.toLowerCase().includes("date")));
				/** @type {string[] | undefined} */
				let categoryLabels;
				if (config?.type === "categorical") {
					const srcIdx = outputColIdxs[colIdx];
					const map = categoricalMaps[srcIdx];
					const labels = new Array(map.size);
					map.forEach((id, key) => {
						labels[id] = key;
					});
					categoryLabels = labels;
				}
				return /** @type {DataColumn} */ ({
					isFloat64: isDate,
					refPoint: relativeData[colIdx].refPoint,
					bounds: relativeData[colIdx].bounds,
					data: relativeData[colIdx].data,
					categoryLabels,
				});
			}),
		};
	});

	return datasets;
}

/**
 * @param {File} file
 * @param {string} type
 * @param {ParseSettings} [settings]
 * @returns {Promise<ParsedDataset[]>}
 */
export async function parseData(file, type, settings) {
	/** @type {Awaited<ReturnType<typeof parseCSV>>} */
	let result;
	if (type === "csv") result = await parseCSV(file, settings);
	else if (type === "json") result = await parseJSON(file, settings);
	else throw new Error(`Unsupported file type: ${type}`);

	/** @type {string[]} */
	const allColumns = result.columns;
	/** @type {Float64Array[]} */
	const allData = result.data;
	/** @type {number} */
	const totalRows = result.rowCount;
	/** @type {Map<string, number>[]} */
	const categoricalMaps = result.categoricalMaps;

	/** @type {Map<string, ColumnConfigEntry>} */
	const configByName = new Map();
	if (settings?.columnConfigs) {
		for (let i = 0; i < settings.columnConfigs.length; i++) {
			const config = settings.columnConfigs[i];
			if (config.name) configByName.set(config.name, config);
		}
	}

	const { groups, splitColIdxSet } = groupDataRows(
		allColumns,
		allData,
		totalRows,
		categoricalMaps,
		configByName,
		settings?.splitByColumns ?? [],
	);

	return buildDatasets(
		groups,
		file,
		allColumns,
		allData,
		totalRows,
		categoricalMaps,
		configByName,
		splitColIdxSet,
		settings,
	);
}

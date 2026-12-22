/** @import { ParseSettings, ColumnConfigEntry } from "./parser-types.js" */
import { createLineDecoder } from "./textEncoding.js";
import { parseValue } from "./value-parser.js";

const QUOTE = 34;
/** Longest quoted cell, in lines; past it the quote was a stray character. */
const MAX_QUOTED_LINES = 100;

/**
 * Splits a record into its raw cells: still quoted and untrimmed.
 * @param {string} line
 * @param {string} delimiter
 * @returns {string[]}
 */
export function splitCSVLine(line, delimiter) {
	if (delimiter.length !== 1) return line.split(delimiter);
	const delimChar = delimiter.charCodeAt(0);
	/** @type {string[]} */
	const vals = [];
	let start = 0;
	for (;;) {
		const end = findNextDelimiterIndex(line, start, line.length, delimChar);
		vals.push(line.substring(start, end));
		if (end >= line.length) return vals;
		start = end + 1;
	}
}

/**
 * The text of a raw cell: trimmed, unquoted, `""` read as `"`.
 * @param {string} raw
 */
export const cellText = (raw) => extractCSVValue(raw, 0, raw.length);

/**
 * Column names of a header record. Columns are addressed by name, so blank
 * ones get a number and repeated ones a suffix.
 * @param {string} line
 * @param {string} delimiter
 * @returns {string[]}
 */
export function headerNames(line, delimiter) {
	/** @type {Set<string>} */
	const seen = new Set();
	return splitCSVLine(line, delimiter).map((raw, i) => {
		const base = cellText(raw).replace(/\s*\n\s*/g, " ") || `Column ${i + 1}`;
		let name = base;
		for (let n = 2; seen.has(name); n++) name = `${base} (${n})`;
		seen.add(name);
		return name;
	});
}

/**
 * Cheap pre-check: only an odd number of quotes can leave a cell open.
 * @param {string} line
 * @returns {boolean}
 */
function hasOddQuotes(line) {
	let odd = false;
	for (let i = line.indexOf('"'); i !== -1; i = line.indexOf('"', i + 1)) {
		odd = !odd;
	}
	return odd;
}

/**
 * Whether a quoted cell is still open at the end of `line`.
 * @param {string} line
 * @param {number} delimChar
 * @param {boolean} open
 * @returns {boolean}
 */
function endsInQuotes(line, delimChar, open) {
	let inQuote = open;
	let cellStart = !open;
	for (let i = 0; i < line.length; i++) {
		const c = line.charCodeAt(i);
		if (inQuote) {
			if (c !== QUOTE) continue;
			if (line.charCodeAt(i + 1) === QUOTE) i++;
			else inQuote = false;
		} else if (c === delimChar) {
			cellStart = true;
		} else if (c === QUOTE && cellStart) {
			inQuote = true;
			cellStart = false;
		} else if (c > 32) {
			cellStart = false;
		}
	}
	return inQuote;
}

/**
 * Joins lines that a quoted cell spans into one record. Unless `final`, an
 * open record at the end is returned as `rest`, to be retried with more lines.
 * @param {string[]} lines
 * @param {string} delimiter
 * @param {boolean} final
 * @returns {{ records: string[]; rest: string[] }}
 */
export function joinQuotedLines(lines, delimiter, final) {
	if (delimiter.length !== 1 || !lines.some((l) => l.includes('"'))) {
		return { records: lines, rest: [] };
	}
	const delimChar = delimiter.charCodeAt(0);
	/** @type {string[]} */
	const records = [];
	for (let i = 0; i < lines.length; i++) {
		let end = i;
		if (hasOddQuotes(lines[i]) && endsInQuotes(lines[i], delimChar, false)) {
			const last = i + MAX_QUOTED_LINES;
			end++;
			while (
				end < lines.length &&
				end < last &&
				endsInQuotes(lines[end], delimChar, true)
			) {
				end++;
			}
			if (end >= lines.length && !final) {
				return { records, rest: lines.slice(i) };
			}
			// Never closed: a stray quote, not a cell that swallows the file.
			if (end >= lines.length || end >= last) end = i;
		}
		records.push(end === i ? lines[i] : lines.slice(i, end + 1).join("\n"));
		i = end;
	}
	return { records, rest: [] };
}

/**
 * @param {string} line
 * @param {string} delimiter
 * @param {ColumnConfigEntry[]} columnConfigs
 * @param {number} capacity
 */
function processCSVHeader(line, delimiter, columnConfigs, capacity) {
	const headers = headerNames(line, delimiter);

	/** @type {Map<number, ColumnConfigEntry>} */
	const configMap = new Map();
	for (let i = 0; i < columnConfigs.length; i++) {
		configMap.set(columnConfigs[i].index, columnConfigs[i]);
	}

	const configsByIndex = new Array(headers.length);
	for (let j = 0; j < headers.length; j++) {
		configsByIndex[j] = configMap.get(j);
	}

	/** @type {number[]} */
	const activeCols = [];
	/** @type {string[]} */
	const finalHeaders = [];

	for (let j = 0; j < headers.length; j++) {
		if (configsByIndex[j]?.type !== "ignore") {
			activeCols.push(j);
			finalHeaders.push(configsByIndex[j]?.name || headers[j]);
		}
	}

	const numActive = activeCols.length;
	const data = new Array(numActive);
	for (let k = 0; k < numActive; k++) {
		data[k] = new Float64Array(capacity);
	}

	const categoricalMaps = new Array(numActive)
		.fill(null)
		.map(() => /** @type {Map<string, number>} */ (new Map()));

	return {
		configsByIndex,
		activeCols,
		finalHeaders,
		numActive,
		data,
		categoricalMaps,
	};
}

/**
 * End of the cell starting at `start`; quotes only count at its beginning.
 * @param {string} line
 * @param {number} start
 * @param {number} lineLen
 * @param {number} delimChar
 * @returns {number}
 */
function findNextDelimiterIndex(line, start, lineLen, delimChar) {
	let end = start;
	let c = line.charCodeAt(end);
	while (end < lineLen && c <= 32 && c !== delimChar) {
		c = line.charCodeAt(++end);
	}
	if (c === QUOTE) {
		let close = line.indexOf('"', end + 1);
		while (close !== -1 && line.charCodeAt(close + 1) === QUOTE) {
			close = line.indexOf('"', close + 2);
		}
		if (close !== -1) end = close + 1;
	}
	while (end < lineLen && line.charCodeAt(end) !== delimChar) end++;
	return end;
}

/**
 * @param {string} line
 * @param {number} start
 * @param {number} end
 * @returns {string}
 */
function extractCSVValue(line, start, end) {
	let vStart = start;
	let vEnd = end - 1;

	// Inline trim() logic
	while (vStart <= vEnd && line.charCodeAt(vStart) <= 32) vStart++;
	while (vEnd >= vStart && line.charCodeAt(vEnd) <= 32) vEnd--;

	if (vStart <= vEnd) {
		// Handle surrounding quotes
		if (
			line.charCodeAt(vStart) === 34 &&
			line.charCodeAt(vEnd) === 34 &&
			vEnd > vStart
		) {
			const text = line.substring(vStart + 1, vEnd);
			return text.includes('""') ? text.replaceAll('""', '"') : text;
		}
		return line.substring(vStart, vEnd + 1);
	}
	return "";
}

/**
 * @param {string} line
 * @param {string} delimiter
 * @param {number} numActive
 * @param {number[]} activeCols
 * @param {(ColumnConfigEntry | undefined)[]} configsByIndex
 * @param {boolean} isComma
 * @param {Map<string, number>[]} categoricalMaps
 * @param {number} actualRowCount
 * @param {Float64Array[]} data
 */
function processCSVRow(
	line,
	delimiter,
	numActive,
	activeCols,
	configsByIndex,
	isComma,
	categoricalMaps,
	actualRowCount,
	data,
) {
	// Optimization: When the delimiter is a single character, avoiding String.split()
	// and manually iterating over the string provides a significant performance boost
	// because it prevents the allocation of intermediate arrays and strings for discarded columns.
	const delimLen = delimiter.length;

	if (delimLen === 1) {
		let start = 0;
		let currentCol = 0;
		const delimChar = delimiter.charCodeAt(0);
		const lineLen = line.length;

		for (let k = 0; k < numActive; k++) {
			const targetCol = activeCols[k];

			// Fast forward to target column
			while (currentCol < targetCol && start < lineLen) {
				start = findNextDelimiterIndex(line, start, lineLen, delimChar);
				if (start < lineLen) {
					start++;
					currentCol++;
				}
			}

			let val = "";
			if (start < lineLen) {
				const end = findNextDelimiterIndex(line, start, lineLen, delimChar);
				val = extractCSVValue(line, start, end);
				start = end + 1;
				currentCol++;
			} else if (start === lineLen) {
				// Handle empty value at the very end of line if we expect it
				if (currentCol < targetCol) {
					val = "";
				}
				// Move past so we don't process it again
				start++;
				currentCol++;
			}

			data[k][actualRowCount] = parseValue(
				val,
				configsByIndex[activeCols[k]],
				isComma,
				categoricalMaps[k],
			);
		}
	} else {
		// Fallback for multi-character delimiters
		const values = line.split(delimiter);
		for (let k = 0; k < numActive; k++) {
			const j = activeCols[k];
			const val = values[j] === undefined ? "" : cellText(values[j]);

			data[k][actualRowCount] = parseValue(
				val,
				configsByIndex[j],
				isComma,
				categoricalMaps[k],
			);
		}
	}
}

/**
 * @param {File} file
 * @param {string} delimiter
 */
async function* readRecords(file, delimiter) {
	const reader = file.stream().getReader();
	const decode = createLineDecoder();
	let buffer = "";

	for (;;) {
		const { done, value } = await reader.read();
		buffer += decode(value, done);
		const lines = buffer.split(/\r?\n/);
		// Keep the last partial line in the buffer
		buffer = done ? "" : (lines.pop() ?? "");
		const { records, rest } = joinQuotedLines(lines, delimiter, done);
		if (rest.length > 0) buffer = `${rest.join("\n")}\n${buffer}`;
		yield records;
		if (done) return;
	}
}

/**
 * @param {File} file
 * @param {ParseSettings} [settings]
 */
export async function parseCSV(file, settings) {
	const {
		delimiter = ",",
		decimalPoint = ".",
		startRow = 1,
		commentChar,
		columnConfigs = [],
	} = settings || {};

	let lineCount = 0;
	let actualRowCount = 0;

	// We don't know the rowCount in advance when streaming, start with a reasonable capacity and double it when needed
	let capacity = 100000;

	let numActive = 0;
	/** @type {number[]} */
	let activeCols = [];
	/** @type {string[]} */
	let finalHeaders = [];
	/** @type {(ColumnConfigEntry | undefined)[]} */
	let configsByIndex = [];
	/** @type {Float64Array[]} */
	let data = [];
	/** @type {Map<string, number>[]} */
	let categoricalMaps = [];
	const isComma = decimalPoint === ",";

	let isFirstLine = true;

	for await (const records of readRecords(file, delimiter)) {
		for (let i = 0; i < records.length; i++) {
			// Not trimmed: a leading tab is an empty first cell.
			const line = records[i];

			// Blank and comment lines do not count towards `startRow`, as in the
			// import dialog's preview.
			if (!line.trim()) continue;
			if (commentChar && line.trimStart().startsWith(commentChar)) continue;

			if (isFirstLine && lineCount === startRow - 1) {
				const headerResult = processCSVHeader(
					line,
					delimiter,
					columnConfigs,
					capacity,
				);
				configsByIndex = headerResult.configsByIndex;
				activeCols = headerResult.activeCols;
				finalHeaders = headerResult.finalHeaders;
				numActive = headerResult.numActive;
				data = headerResult.data;
				categoricalMaps = headerResult.categoricalMaps;
				isFirstLine = false;
			}

			if (lineCount >= startRow && !isFirstLine) {
				// Ensure capacity
				if (actualRowCount >= capacity) {
					capacity *= 2;
					for (let k = 0; k < numActive; k++) {
						const newData = new Float64Array(capacity);
						newData.set(data[k]);
						data[k] = newData;
					}
				}

				processCSVRow(
					line,
					delimiter,
					numActive,
					activeCols,
					configsByIndex,
					isComma,
					categoricalMaps,
					actualRowCount,
					data,
				);
				actualRowCount++;
			}
			lineCount++;
		}
	}

	if (actualRowCount === 0 && lineCount === 0) {
		throw new Error("Empty CSV file");
	}
	if (isFirstLine) {
		throw new Error(`the file has no row ${startRow} to read column names from`);
	}

	for (let k = 0; k < numActive; k++) {
		if (data[k].length !== actualRowCount) {
			data[k] = data[k].subarray(0, actualRowCount);
		}
	}

	return {
		columns: finalHeaders,
		rowCount: actualRowCount,
		data: data,
		categoricalMaps,
	};
}

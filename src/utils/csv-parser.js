/** @import { ParseSettings } from "./parser-types.js" */
import { createLineDecoder } from "./textEncoding.js";
import { openColumns, parsedColumns, parseValue } from "./value-parser.js";
/** @import { OpenColumn } from "./value-parser.js" */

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
	const delimChar = delimiter.charCodeAt(0);
	/** @type {string[]} */
	const vals = [];
	let start = 0;
	for (;;) {
		const end = cellEnd(line, start, delimChar);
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
	if (!lines.some((l) => l.includes('"'))) return { records: lines, rest: [] };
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
 * End of the cell starting at `start`; quotes only count at its beginning.
 * @param {string} line
 * @param {number} start
 * @param {number} delimChar
 * @returns {number}
 */
function cellEnd(line, start, delimChar) {
	const lineLen = line.length;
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

const POWERS_OF_TEN = Array.from({ length: 16 }, (_, i) => 10 ** i);
/** Where the number ends that `plainNumber` has read. */
let numberEnd = 0;

/**
 * Reads the cell at `start` without cutting it out of the line, if it holds
 * nothing but a number like -12.5; else NaN. Up to 15 digits and the power of
 * ten are exact as doubles, so their quotient is what `Number` would give.
 * @param {string} line
 * @param {number} start
 * @param {number} delimChar
 * @param {number} pointChar
 * @returns {number}
 */
function plainNumber(line, start, delimChar, pointChar) {
	const negative = line.charCodeAt(start) === 45;
	const first = negative ? start + 1 : start;
	let at = first;
	let digits = 0;
	let point = -1;
	for (; at < line.length; at++) {
		const c = line.charCodeAt(at);
		if (c >= 48 && c <= 57) digits = digits * 10 + c - 48;
		else if (c === delimChar) break;
		else if (c === pointChar && point < 0) point = at;
		else return NaN;
	}
	const count = at - first - (point < 0 ? 0 : 1);
	if (count < 1 || count > 15) return NaN;
	numberEnd = at;
	const value = point < 0 ? digits : digits / POWERS_OF_TEN[at - point - 1];
	return negative ? -value : value;
}

/**
 * @param {string} line
 * @param {number} delimChar
 * @param {boolean} isComma
 * @param {OpenColumn[]} columns
 * @param {number} row
 */
function readRow(line, delimChar, isComma, columns, row) {
	const pointChar = isComma ? 44 : 46;
	let start = 0;
	let index = 0;
	for (const { index: wanted, config, values, categories } of columns) {
		for (; index < wanted; index++) start = cellEnd(line, start, delimChar) + 1;
		const type = config?.type;
		let value =
			type === "date" || type === "categorical"
				? NaN
				: plainNumber(line, start, delimChar, pointChar);
		if (Number.isNaN(value)) {
			numberEnd = cellEnd(line, start, delimChar);
			const text = extractCSVValue(line, start, numberEnd);
			value = parseValue(text, config, isComma, categories);
		}
		values[row] = value;
		start = numberEnd + 1;
		index++;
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

	const delimChar = delimiter.charCodeAt(0);
	const isComma = decimalPoint === ",";
	let lineCount = 0;
	let rowCount = 0;
	// How many rows there are only shows at the end.
	let capacity = 100_000;
	/** @type {OpenColumn[] | undefined} */
	let columns;

	for await (const records of readRecords(file, delimiter)) {
		// Not trimmed: a leading tab is an empty first cell.
		for (const line of records) {
			// Blank and comment lines do not count towards `startRow`, as in the
			// import dialog's preview.
			if (!line.trim()) continue;
			if (commentChar && line.trimStart().startsWith(commentChar)) continue;

			lineCount++;
			if (!columns) {
				if (lineCount === startRow)
					columns = openColumns(
						headerNames(line, delimiter),
						columnConfigs,
						capacity,
					);
				continue;
			}
			if (rowCount === capacity) {
				capacity *= 2;
				for (const column of columns) {
					const values = new Float64Array(capacity);
					values.set(column.values);
					column.values = values;
				}
			}
			readRow(line, delimChar, isComma, columns, rowCount++);
		}
	}

	if (lineCount === 0) throw new Error("Empty CSV file");
	if (!columns)
		throw new Error(`the file has no row ${startRow} to read column names from`);
	return parsedColumns(columns, rowCount);
}

/** @import { ColumnConfig } from "../../types/import.js" */
import {
	cellText,
	headerNames,
	joinQuotedLines,
	splitCSVLine,
} from "../csv-parser.js";
import { secureJSONParse } from "../json.js";
import { detectColumnTypeAndFormat } from "./detectors.js";

/**
 * @typedef {object} PreviewData
 * @property {string[]} headers
 * @property {Record<string, string>[] | string[][]} rows
 * @property {string[]} skippedLines
 * @property {number | null} gapStart
 * @property {number} totalRows
 * @property {string[][]} [sample] Rows from all over the preview text, for type detection.
 * @property {string[][]} [tail] Last rows of the data that `rows` lack; undefined if not known.
 */

const SAMPLE_ROWS = 200;

/**
 * The records the parser sees: no blank lines, no comment lines.
 * @param {string} fileContent
 * @param {string} delimiter
 * @param {string} commentChar
 * @returns {string[]}
 */
export const contentRecords = (fileContent, delimiter, commentChar) =>
	joinQuotedLines(fileContent.split(/\r?\n/), delimiter, true).records.filter(
		(l) => {
			const trimmed = l.trim();
			return trimmed && !(commentChar && trimmed.startsWith(commentChar));
		},
	);

/**
 * @param {string} fileContent
 * @param {"csv" | "json" | "excel"} fileType
 * @param {string} delimiter
 * @param {number} startRow
 * @param {string} commentChar
 * @returns {PreviewData}
 */
export function generatePreviewData(
	fileContent,
	fileType,
	delimiter,
	startRow,
	commentChar,
	/** `fileContent` is only the start of the data, so its tail is not the file's. */
	truncated = false,
	/** The last lines of the data, if `fileContent` lacks them. */
	tailContent = "",
) {
	const HEAD = 25;
	const TAIL = 25;
	/**
	 * @template T
	 * @param {T[]} arr
	 * @returns {{ rows: T[]; gapStart: number | null; totalRows: number }}
	 */
	const trim = (arr) => {
		if (truncated) {
			const rows = arr.slice(0, HEAD + TAIL);
			return { rows, gapStart: null, totalRows: rows.length };
		}
		if (arr.length <= HEAD + TAIL) {
			return { rows: arr, gapStart: null, totalRows: arr.length };
		}
		return {
			rows: [...arr.slice(0, HEAD), ...arr.slice(-TAIL)],
			gapStart: HEAD,
			totalRows: arr.length,
		};
	};

	if (fileType === "json") {
		try {
			const parsed = /** @type {unknown} */ (secureJSONParse(fileContent));
			const allRows = /** @type {Record<string, string>[]} */ (
				Array.isArray(parsed) ? parsed : [parsed]
			);
			const headers = Object.keys(
				/** @type {Record<string, unknown>} */ (allRows[0]) || {},
			);
			const { rows, gapStart, totalRows } = trim(allRows);
			return {
				headers,
				rows,
				skippedLines: [],
				gapStart,
				totalRows,
				tail: truncated ? undefined : [],
			};
		} catch {
			return {
				headers: [],
				rows: [],
				skippedLines: [],
				gapStart: null,
				totalRows: 0,
			};
		}
	}

	const lines = contentRecords(fileContent, delimiter, commentChar);

	if (lines.length === 0) {
		return {
			headers: [],
			rows: [],
			skippedLines: [],
			gapStart: null,
			totalRows: 0,
		};
	}

	const headerRowIndex = Math.max(0, startRow - 1);
	const skippedLines = lines.slice(0, headerRowIndex);
	const headerLine = lines[headerRowIndex] || "";
	const headers = headerNames(headerLine, delimiter);
	const allDataLines = lines.slice(headerRowIndex + 1);
	const { rows: keptLines, gapStart, totalRows } = trim(allDataLines);
	/** @param {string} line */
	const toCells = (line) => splitCSVLine(line, delimiter).map(cellText);
	const rows = keptLines.map(toCells);
	const step = Math.max(1, Math.ceil(allDataLines.length / SAMPLE_ROWS));
	const sample = allDataLines.filter((_, i) => i % step === 0).map(toCells);
	const tail =
		truncated && !tailContent
			? undefined
			: contentRecords(tailContent, delimiter, commentChar).map(toCells);

	return { headers, rows, skippedLines, gapStart, totalRows, sample, tail };
}

/**
 * The filled cells of a column.
 * @param {readonly (Record<string, unknown> | string[])[]} rows
 * @param {Pick<ColumnConfig, "index" | "name">} column
 */
const filledCells = (rows, { index, name }) =>
	rows
		.map((row) => String((Array.isArray(row) ? row[index] : row[name]) ?? ""))
		.map((cell) => cell.trim())
		.filter((cell) => cell !== "");

/**
 * @param {PreviewData} previewData
 * @param {Record<number, Partial<ColumnConfig>>} columnOverrides
 * @param {string} decimalPoint
 * @returns {ColumnConfig[]}
 */
export function generateColumnConfigs(
	previewData,
	columnOverrides,
	decimalPoint,
) {
	return previewData.headers.map((name, index) => {
		const override = columnOverrides[index];
		const { type: autoType, dateFormat: autoFormat } = detectColumnTypeAndFormat(
			filledCells(previewData.sample ?? previewData.rows, { index, name }),
			decimalPoint,
		);

		if (override) {
			return {
				index,
				name,
				type: override.type || autoType,
				dateFormat: override.dateFormat || autoFormat,
				...override,
			};
		}

		return { index, name, type: autoType, dateFormat: autoFormat };
	});
}

/**
 * Whether a column says the same in every row, as far as one can tell. The end
 * counts too: a table sorted by quarter starts with many equal ones. A note
 * below the table does not.
 * @param {PreviewData} data
 * @param {ColumnConfig} column
 * @returns {boolean}
 */
function isConstant(data, column) {
	if (!data.tail) return false;
	const cells = filledCells(data.sample ?? data.rows, column);
	const last = filledCells(data.tail, column);
	return (
		cells.every((cell) => cell === cells[0]) &&
		last.filter((cell) => cell === cells[0]).length * 2 >= last.length
	);
}

const YEAR_NAME = /years?\b|jahre?\b/i;
const YEAR = /^(?:1[5-9]|2[01])\d\d$/;

/**
 * @param {PreviewData} data
 * @param {ColumnConfig} column
 * @returns {boolean}
 */
const holdsYears = (data, column) =>
	column.type === "numeric" &&
	YEAR_NAME.test(column.name) &&
	filledCells(data.sample ?? data.rows, column).every((c) => YEAR.test(c));

/**
 * The chosen column, or else the first one with dates, with years, or with
 * anything that is not the same in every row.
 * @param {ColumnConfig[]} columnConfigs
 * @param {string | null} xAxisColumnOverride
 * @param {PreviewData} data
 * @returns {string}
 */
export function getPreferredXAxisColumn(
	columnConfigs,
	xAxisColumnOverride,
	data,
) {
	const nonIgnored = columnConfigs.filter((c) => c.type !== "ignore");
	if (
		xAxisColumnOverride &&
		nonIgnored.some((c) => c.name === xAxisColumnOverride)
	) {
		return xAxisColumnOverride;
	}
	const varying = nonIgnored.filter((c) => !isConstant(data, c));
	const best =
		varying.find((c) => c.type === "date") ??
		varying.find((c) => holdsYears(data, c)) ??
		varying[0] ??
		nonIgnored[0];
	return best?.name ?? "";
}

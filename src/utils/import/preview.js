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

	return { headers, rows, skippedLines, gapStart, totalRows, sample };
}

/**
 * @param {PreviewData} previewData
 * @param {Record<number, Partial<ColumnConfig>>} columnOverrides
 * @param {string} decimalPoint
 * @param {"csv" | "json" | "excel"} fileType
 * @returns {ColumnConfig[]}
 */
export function generateColumnConfigs(
	previewData,
	columnOverrides,
	decimalPoint,
	fileType,
) {
	return previewData.headers.map((name, index) => {
		const override = columnOverrides[index];

		const values =
			fileType === "json"
				? /** @type {Record<string, unknown>[]} */ (previewData.rows).map(
						(row) => row[name],
					)
				: (previewData.sample ?? /** @type {string[][]} */ (previewData.rows)).map(
						(row) => row[index],
					);
		const { type: autoType, dateFormat: autoFormat } = detectColumnTypeAndFormat(
			values.map((v) => String(v ?? "")),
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
 * @param {ColumnConfig[]} columnConfigs
 * @param {string | null} xAxisColumnOverride
 * @returns {string}
 */
export function getPreferredXAxisColumn(columnConfigs, xAxisColumnOverride) {
	const nonIgnored = columnConfigs.filter((c) => c.type !== "ignore");
	if (
		xAxisColumnOverride &&
		nonIgnored.some((c) => c.name === xAxisColumnOverride)
	) {
		return xAxisColumnOverride;
	}
	return (
		nonIgnored.find((c) => c.type === "date")?.name || nonIgnored[0]?.name || ""
	);
}

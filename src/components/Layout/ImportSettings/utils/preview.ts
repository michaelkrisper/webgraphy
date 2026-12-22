import type { ColumnConfig } from "../../../../types/import";
import {
	cellText,
	headerNames,
	joinQuotedLines,
	splitCSVLine,
} from "../../../../utils/csv-parser";
import { secureJSONParse } from "../../../../utils/json";
import { detectColumnTypeAndFormat } from "./detectors";

export interface PreviewData {
	headers: string[];
	rows: Record<string, string>[] | string[][];
	skippedLines: string[];
	gapStart: number | null;
	totalRows: number;
	/** Rows from all over the preview text, for type detection. */
	sample?: string[][];
}

const SAMPLE_ROWS = 200;

/** The records the parser sees: no blank lines, no comment lines. */
export const contentRecords = (
	fileContent: string,
	delimiter: string,
	commentChar: string,
): string[] =>
	joinQuotedLines(fileContent.split(/\r?\n/), delimiter, true).records.filter(
		(l) => {
			const trimmed = l.trim();
			return trimmed && !(commentChar && trimmed.startsWith(commentChar));
		},
	);

export function generatePreviewData(
	fileContent: string,
	fileType: "csv" | "json" | "excel",
	delimiter: string,
	startRow: number,
	commentChar: string,
	/** `fileContent` is only the start of the data, so its tail is not the file's. */
	truncated = false,
): PreviewData {
	const HEAD = 25;
	const TAIL = 25;
	const trim = <T>(
		arr: T[],
	): { rows: T[]; gapStart: number | null; totalRows: number } => {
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
			const parsed = secureJSONParse(fileContent) as unknown;
			const allRows = (Array.isArray(parsed) ? parsed : [parsed]) as Record<
				string,
				string
			>[];
			const headers = Object.keys((allRows[0] as Record<string, unknown>) || {});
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
	const toCells = (line: string) => splitCSVLine(line, delimiter).map(cellText);
	const rows = keptLines.map(toCells);
	const step = Math.max(1, Math.ceil(allDataLines.length / SAMPLE_ROWS));
	const sample = allDataLines.filter((_, i) => i % step === 0).map(toCells);

	return { headers, rows, skippedLines, gapStart, totalRows, sample };
}

export function generateColumnConfigs(
	previewData: PreviewData,
	columnOverrides: Record<number, Partial<ColumnConfig>>,
	decimalPoint: string,
	fileType: "csv" | "json" | "excel",
): ColumnConfig[] {
	return previewData.headers.map((name, index) => {
		const override = columnOverrides[index];

		const values =
			fileType === "json"
				? (previewData.rows as Record<string, unknown>[]).map((row) => row[name])
				: (previewData.sample ?? (previewData.rows as string[][])).map(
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

export function getPreferredXAxisColumn(
	columnConfigs: ColumnConfig[],
	xAxisColumnOverride: string | null,
): string {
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

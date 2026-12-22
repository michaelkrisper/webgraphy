import type { ColumnType } from "../../../../types/import";
import { cellText, splitCSVLine } from "../../../../utils/csv-parser";
import { isNumberText } from "../../../../utils/value-parser";

const CONSISTENCY_WEIGHT = 1000;
const MAX_LINES_TO_SAMPLE = 100;

export function calculateDelimiterScore(
	lines: string[],
	delimiter: string,
): number {
	let totalCount = 0;
	const counts = new Map<number, number>();
	let maxConsistency = 0;

	for (const line of lines) {
		const count = splitCSVLine(line, delimiter).length - 1;
		totalCount += count;
		if (count > 0) {
			const c = (counts.get(count) || 0) + 1;
			counts.set(count, c);
			maxConsistency = Math.max(maxConsistency, c);
		}
	}

	// Score: number of lines with the most consistent non-zero count,
	// plus a small bonus for total count to break ties.
	return maxConsistency * CONSISTENCY_WEIGHT + totalCount;
}

const sampleLines = (fileContent: string) =>
	fileContent.split(/\r?\n/, MAX_LINES_TO_SAMPLE).filter((l) => l.trim());

export function detectDelimiter(
	fileContent: string,
	fileType: "csv" | "json" | "excel",
): string {
	if (fileType !== "csv" && fileType !== "excel") return ",";
	if (!fileContent) return ",";

	const lines = sampleLines(fileContent);
	if (lines.length === 0) return ",";

	const candidates = [",", ";", "\t", "|"];
	let best = ",";
	let maxScore = -1;

	for (const d of candidates) {
		const score = calculateDelimiterScore(lines, d);
		if (score > maxScore) {
			maxScore = score;
			best = d;
		}
	}
	return best;
}

const NUMERIC_CELL = /^[+-]?\d[\d.,' \u00a0\u202f\u2019]*(?:e[+-]?\d+)?\s*%?$/i;

/**
 * The decimal point the numeric cells agree on. Dates ("05.03.2024") are no
 * evidence, a repeated character ("1.234.567") groups thousands, and of two
 * different ones ("1.234,5") the last is the decimal point.
 */
export function detectDecimalPoint(
	fileContent: string,
	delimiter: string,
): string {
	let balance = 0;
	// "1,234" is either 1.234 or 1234: only counts when nothing else decides.
	let weakBalance = 0;

	for (const line of sampleLines(fileContent)) {
		for (const raw of splitCSVLine(line, delimiter)) {
			const cell = cellText(raw);
			if (!NUMERIC_CELL.test(cell) || matchDate(cell)) continue;
			const dots = cell.split(".").length - 1;
			const commas = cell.split(",").length - 1;
			if (dots + commas === 0) continue;
			if (dots && commas) {
				balance += cell.lastIndexOf(",") > cell.lastIndexOf(".") ? 1 : -1;
			} else if (dots + commas > 1) {
				balance += dots ? 1 : -1;
			} else if (/^[+-]?[1-9]\d{0,2}[.,]\d{3}$/.test(cell)) {
				// In a comma-separated file a quoted "1,234" is a thousand.
				weakBalance += commas && delimiter !== "," ? 1 : -1;
			} else {
				balance += commas ? 1 : -1;
			}
		}
	}

	return (balance || weakBalance) > 0 ? "," : ".";
}

/** Placeholders for "no value"; they say nothing about a column's type. */
const MISSING =
	/^(?:#?n\/?a|nan|null|none|undefined|[+-]?inf(?:inity)?|[-–—]+|\?+)$/i;

const DATE =
	/^(\d{1,4})([-./])(\d{1,2})\2(\d{1,4})(?:(?:T|,?\s+)\d{1,2}:\d{2}(:\d{2}(?:[.,]\d+)?)?(?:\s*([ap]m))?)?$/i;

/** ISO with an offset, or a month name: left to the Date constructor. */
const NATIVE_DATE =
	/^\d{4}-\d{2}(?:-\d{2}[T ]|$)|\d.*\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec).*\d/i;

function matchDate(value: string): RegExpExecArray | null {
	const m = DATE.exec(value);
	if (!m) return null;
	const [first, last] = [m[1].length, m[4].length];
	const yearFirst = first === 4 && last <= 2;
	const yearLast = first <= 2 && (last === 4 || last === 2);
	return yearFirst || yearLast ? m : null;
}

/** The pattern all these dates share, e.g. "DD.MM.YYYY HH:mm". */
function dateFormatOf(dates: RegExpExecArray[]): string {
	const [, first, sep, , last] = dates[0];
	const half = dates.some((m) => m[6]);
	let date: string;
	if (first.length === 4) {
		date = ["YYYY", "MM", "DD"].join(sep);
	} else {
		// Only a value above 12 tells the day from the month; am/pm hints at
		// the US order, otherwise the day comes first.
		const monthFirst =
			!dates.some((m) => Number(m[1]) > 12) &&
			(dates.some((m) => Number(m[3]) > 12) || (half && sep === "/"));
		date = [
			...(monthFirst ? ["MM", "DD"] : ["DD", "MM"]),
			last.length === 4 ? "YYYY" : "YY",
		].join(sep);
	}
	if (!dates.some((m) => m[0].includes(":"))) return date;
	const seconds = dates.some((m) => m[5]) ? ":ss" : "";
	return `${date} ${half ? "hh" : "HH"}:mm${seconds}${half ? " A" : ""}`;
}

const isNativeDate = (v: string) =>
	NATIVE_DATE.test(v) && !Number.isNaN(Date.parse(v));

/** Whether one cell reads as `type`; gaps and placeholders fit any type. */
export function cellFitsType(
	cell: string,
	type: ColumnType,
	decimalPoint: string,
): boolean {
	if (cell === "" || MISSING.test(cell)) return true;
	if (type === "numeric") return isNumberText(cell, decimalPoint === ",");
	if (type === "date") return matchDate(cell) !== null || isNativeDate(cell);
	return true;
}

/**
 * Type of a column from sampled cells. The majority decides, so a units row,
 * a gap or an error code among the numbers does not change the type.
 */
export function detectColumnTypeAndFormat(
	values: readonly string[],
	decimalPoint: string,
): { type: ColumnType; dateFormat?: string } {
	const filled = values.map((v) => v.trim()).filter((v) => v !== "");
	if (filled.length === 0) return { type: "ignore" };
	const known = filled.filter((v) => !MISSING.test(v));
	const isMajority = (n: number) => n * 2 > known.length;

	const isComma = decimalPoint === ",";
	const numbers = known.filter((v) => isNumberText(v, isComma)).length;
	if (known.length === 0 || isMajority(numbers)) {
		return { type: "numeric", dateFormat: undefined };
	}
	const dates = known.map(matchDate).filter((m) => m !== null);
	if (isMajority(dates.length)) {
		return { type: "date", dateFormat: dateFormatOf(dates) };
	}
	const native = known.filter(isNativeDate).length;
	return {
		type: isMajority(native) ? "date" : "categorical",
		dateFormat: undefined,
	};
}

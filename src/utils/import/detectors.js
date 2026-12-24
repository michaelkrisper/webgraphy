/** @import { ColumnType } from "../../types/import.js" */
import { cellText, splitCSVLine } from "../csv-parser.js";
import { isNumberText } from "../value-parser.js";

const CONSISTENCY_WEIGHT = 1000;
const MAX_LINES_TO_SAMPLE = 100;

/**
 * @param {string[]} lines
 * @param {string} delimiter
 * @returns {number}
 */
export function calculateDelimiterScore(lines, delimiter) {
	let totalCount = 0;
	/** @type {Map<number, number>} */
	const counts = new Map();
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

/** @param {string} fileContent */
const sampleLines = (fileContent) =>
	fileContent.split(/\r?\n/, MAX_LINES_TO_SAMPLE).filter((l) => l.trim());

/**
 * @param {string} fileContent
 * @param {"csv" | "json" | "excel"} fileType
 * @returns {string}
 */
export function detectDelimiter(fileContent, fileType) {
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
 * @param {string} fileContent
 * @param {string} delimiter
 * @returns {string}
 */
export function detectDecimalPoint(fileContent, delimiter) {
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

/**
 * How statistics mark values that are unknown or kept secret. On their own,
 * they may be a column of flags.
 */
const WITHHELD = /^(?:\*+|\.+|…|:|\[[cuwxz]\])$/;

/** @param {string} cell */
const isPlaceholder = (cell) => MISSING.test(cell) || WITHHELD.test(cell);

const DATE =
	/^(\d{1,4})([-./])(\d{1,2})\2(\d{1,4})(?:(?:T|,?\s+)\d{1,2}:\d{2}(:\d{2}(?:[.,]\d+)?)?(?:\s*([ap]m))?)?$/i;

/** ISO with an offset, or a month name: left to the Date constructor. */
const NATIVE_DATE =
	/^\d{4}-\d{2}(?:-\d{2}[T ]|$)|\d.*\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec).*\d/i;

/**
 * @param {string} value
 * @returns {RegExpExecArray | null}
 */
function matchDate(value) {
	const m = DATE.exec(value);
	if (!m) return null;
	const [first, last] = [m[1].length, m[4].length];
	const yearFirst = first === 4 && last <= 2;
	const yearLast = first <= 2 && (last === 4 || last === 2);
	return yearFirst || yearLast ? m : null;
}

/**
 * The pattern all these dates share, e.g. "DD.MM.YYYY HH:mm".
 * @param {RegExpExecArray[]} dates
 * @returns {string}
 */
function dateFormatOf(dates) {
	const [, first, sep, , last] = dates[0];
	const half = dates.some((m) => m[6]);
	/** @type {string} */
	let date;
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

/** @param {string} v */
const isNativeDate = (v) => NATIVE_DATE.test(v) && !Number.isNaN(Date.parse(v));

/**
 * Whether one cell reads as `type`; gaps and placeholders fit any type.
 * @param {string} cell
 * @param {ColumnType} type
 * @param {string} decimalPoint
 * @returns {boolean}
 */
export function cellFitsType(cell, type, decimalPoint) {
	if (cell === "" || isPlaceholder(cell)) return true;
	if (type === "numeric") return isNumberText(cell, decimalPoint === ",");
	if (type === "date") return matchDate(cell) !== null || isNativeDate(cell);
	return true;
}

/**
 * Type of a column from sampled cells. The majority decides, so a units row,
 * a gap or an error code among the numbers does not change the type.
 * @param {readonly string[]} values
 * @param {string} decimalPoint
 * @returns {{ type: ColumnType; dateFormat?: string }}
 */
export function detectColumnTypeAndFormat(values, decimalPoint) {
	const filled = values.map((v) => v.trim()).filter((v) => v !== "");
	if (filled.length === 0) return { type: "ignore" };
	const known = filled.filter((v) => !isPlaceholder(v));
	/** @param {number} n */
	const isMajority = (n) => n * 2 > known.length;

	const isComma = decimalPoint === ",";
	const numbers = known.filter((v) => isNumberText(v, isComma)).length;
	const areFlags = known.length === 0 && filled.some((v) => WITHHELD.test(v));
	if (isMajority(numbers) || (known.length === 0 && !areFlags)) {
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

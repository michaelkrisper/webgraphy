import { cellText, splitCSVLine } from "../csv-parser.js";
import { cellFitsType, detectColumnTypeAndFormat } from "./detectors.js";

const MAX_RECORDS = 100;
/** Rows in a row that must look like data before the table counts as begun. */
const DATA_RUN = 3;

const UNIT =
	/^(?:\[.*\]|\(.*\)|[°%‰Ω].*|[kmcµμnMGh]?(?:s|m|g|A|V|W|Hz|Pa|K|N|J|l|L|bar|Wh|Ah|VA|mol)(?:[²³23])?(?:\/.+)?|h|d|min|sec|rpm|ppm|ppb|psi|deg|-)$/;

/** @param {string[]} cells */
const filledCount = (cells) => cells.filter((c) => c !== "").length;

/**
 * @param {string[][]} rows
 * @returns {number}
 */
function mostCommonWidth(rows) {
	/** @type {Map<number, number>} */
	const counts = new Map();
	let best = 1;
	for (const { length } of rows) {
		counts.set(length, (counts.get(length) ?? 0) + 1);
		const diff = (counts.get(length) ?? 0) - (counts.get(best) ?? 0);
		if (diff > 0 || (diff === 0 && length > best)) best = length;
	}
	return best;
}

/**
 * 1-based row holding the column names, past any title or metadata lines.
 *
 * Looks for the first run of rows whose cells fit the types of their columns;
 * the names are in the row above it, or one higher when units lie between.
 * @param {readonly string[]} records
 * @param {string} delimiter
 * @param {string} decimalPoint
 * @returns {number}
 */
export function detectHeaderRow(records, delimiter, decimalPoint) {
	const rows = records
		.slice(0, MAX_RECORDS)
		.map((r) => splitCSVLine(r, delimiter).map(cellText));
	const width = mostCommonWidth(rows);
	if (width < 2) return 1;

	const table = rows.filter((r) => r.length === width);
	const types = Array.from(
		{ length: width },
		(_, c) =>
			detectColumnTypeAndFormat(
				table.map((r) => r[c]),
				decimalPoint,
			).type,
	);
	/**
	 * @param {string[]} cells
	 * @returns {boolean}
	 */
	const isData = (cells) => {
		if (cells.length !== width) return false;
		let typed = 0;
		let fitting = 0;
		for (let c = 0; c < width; c++) {
			if (cells[c] === "") continue;
			if (types[c] !== "numeric" && types[c] !== "date") continue;
			typed++;
			if (cellFitsType(cells[c], types[c], decimalPoint)) fitting++;
		}
		return fitting * 2 > typed;
	};
	/**
	 * @param {string[] | undefined} cells
	 * @returns {boolean}
	 */
	const canBeHeader = (cells) =>
		cells?.length === width && filledCount(cells) * 2 >= width;

	const data = rows.map(isData);
	const start = data.findIndex(
		(d, i) => d && data.slice(i, i + DATA_RUN).every(Boolean),
	);
	// Text only: the first row as wide as the table.
	if (start === -1) return Math.max(0, rows.findIndex(canBeHeader)) + 1;

	let header = start - 1;
	while (header >= 0 && filledCount(rows[header]) === 0) header--;
	if (!canBeHeader(rows[header])) return start + 1;
	const units = rows[header].filter((c) => UNIT.test(c)).length;
	if (
		units * 2 >= filledCount(rows[header]) &&
		canBeHeader(rows[header - 1]) &&
		!data[header - 1]
	) {
		header--;
	}
	return header + 1;
}

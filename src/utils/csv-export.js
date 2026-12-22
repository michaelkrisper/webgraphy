/**
 * @import {
 *   DataColumn,
 *   Dataset,
 *   SeriesConfig,
 *   XAxisConfig,
 * } from "../services/persistence.js"
 */
import { getAxisById } from "./axisCalculations.js";
import { getColumnIndex } from "./columns.js";

/**
 * CSV/TSV serialisation of dataset columns. Pure: the chunked driver and the
 * download live in `services/csvExport.js`.
 */

/**
 * Excel decodes a BOM-less CSV in the legacy ANSI code page, which mangles
 * every non-ASCII header ("°C", "m²"); the UTF-8 BOM is the only signal it
 * honours. pandas, R and LibreOffice all skip it, so it costs nothing there.
 */
export const UTF8_BOM = "\uFEFF";

/** RFC 4180 record separator. */
export const CSV_EOL = "\r\n";

/** @typedef {"number" | "date" | "category"} CellKind */

/**
 * Mirrors `xModeFor`, so a column exports as the axis shows it.
 * @param {DataColumn} col
 * @returns {CellKind}
 */
export function columnKind(col) {
	if (col.categoryLabels) return "category";
	return col.isFloat64 ? "date" : "number";
}

const FORMULA_TRIGGER = /^[=+\-@\t\r]/;

/**
 * A text cell made safe for spreadsheets: a leading `= + - @ TAB CR` would be
 * evaluated as a formula, so it is defused with a `'` prefix; the result is
 * then quoted per RFC 4180 if it contains the delimiter, a quote or a newline.
 * Only for text — numbers go through {@link formatStoredNumber} and keep
 * their sign.
 * @param {string} text
 * @returns {string}
 */
export function escapeTextCell(text, delimiter = ",") {
	const safe = FORMULA_TRIGGER.test(text) ? `'${text}` : text;
	if (
		safe.includes(delimiter) ||
		safe.includes('"') ||
		safe.includes("\n") ||
		safe.includes("\r")
	) {
		return `"${safe.replaceAll('"', '""')}"`;
	}
	return safe;
}

/**
 * @param {string} s
 * @param {number} rel
 * @param {number} ref
 */
const fits = (s, rel, ref) => Math.fround(Number(s) - ref) === rel;

/**
 * The shortest decimal that re-imports to the same stored value.
 *
 * A column stores `rel = fround(value - refPoint)`, so its precision is the
 * Float32 resolution of `rel`, not of the reconstructed float64 `rel + ref`.
 * Printing the latter with `String()` would emit up to 17 digits of which the
 * last ~9 are noise; instead this finds the fewest decimals whose value maps
 * back to the identical Float32 through the parser's own
 * `fround(value - refPoint)`.
 * @param {number} rel
 * @param {number} ref
 * @returns {string}
 */
export function formatStoredNumber(rel, ref) {
	return formatStoredNumberD(rel, ref, 6)[0];
}

const MAX_FIXED_DECIMALS = 22;
const POW10 = Array.from({ length: MAX_FIXED_DECIMALS + 1 }, (_, i) => 10 ** i);

/**
 * `v` with `d` decimals, built from an integer: `toFixed`/`toPrecision` go
 * through V8's slow bignum path and dominate a 10M-row export. Null when the
 * scaled value no longer fits a safe integer.
 * @param {number} v
 * @param {number} d
 * @returns {string | null}
 */
function scaledFixed(v, d) {
	const m = Math.round(v * POW10[d]);
	if (!(Math.abs(m) < Number.MAX_SAFE_INTEGER)) return null;
	if (d === 0) return String(m);
	let digits = String(Math.abs(m));
	if (digits.length <= d) digits = "0".repeat(d + 1 - digits.length) + digits;
	const cut = digits.length - d;
	return `${m < 0 ? "-" : ""}${digits.slice(0, cut)}.${digits.slice(cut)}`;
}

/**
 * Returns the string and the decimal count it used. `hint` is the previous
 * cell's count — consecutive values of a column need nearly the same number
 * of decimals, which keeps the search at about two probes per cell.
 * @param {number} rel
 * @param {number} ref
 * @param {number} hint
 * @returns {[string, number]}
 */
function formatStoredNumberD(rel, ref, hint) {
	const v = rel + ref;
	let d = hint;
	let s = scaledFixed(v, d);
	if (s !== null && fits(s, rel, ref)) {
		while (d > 0) {
			const shorter = scaledFixed(v, d - 1);
			if (shorter === null || !fits(shorter, rel, ref)) break;
			s = shorter;
			d--;
		}
		return [s, d];
	}
	// Too large for this many decimals: restart the search from integers.
	if (s === null) d = -1;
	while (d < MAX_FIXED_DECIMALS) {
		d++;
		s = scaledFixed(v, d);
		if (s === null) break;
		if (fits(s, rel, ref)) return [s, d];
	}
	// Beyond the fixed-point range (|v| >= ~1e15, or tiny magnitudes): search
	// significant digits instead; `String(Number())` drops trailing zeros.
	for (let p = 1; p < 17; p++) {
		const t = v.toPrecision(p);
		if (fits(t, rel, ref)) return [String(Number(t)), hint];
	}
	return [String(v), hint];
}

// Date's valid range, ±8.64e15 ms; `toISOString` throws outside it.
const MAX_DATE_SECONDS = 8.64e12;

/**
 * Epoch seconds as UTC ISO 8601 with milliseconds, or null outside Date's range.
 * @param {number} seconds
 * @returns {string | null}
 */
export function formatIsoDate(seconds) {
	if (!Number.isFinite(seconds) || Math.abs(seconds) > MAX_DATE_SECONDS) {
		return null;
	}
	// Rounded, not truncated: `new Date()` would drop a .9999 ms float residue.
	return new Date(Math.round(seconds * 1000)).toISOString();
}

/**
 * Formats one stored cell of `col`. Stateful per column (the digit hint), so
 * create one per column and call it row by row.
 * @param {DataColumn} col
 * @returns {(rel: number) => string}
 */
export function makeCellFormatter(col, delimiter = ",") {
	const ref = col.refPoint;
	const kind = columnKind(col);
	let hint = 6;
	/** @param {number} rel */
	const number = (rel) => {
		const [s, d] = formatStoredNumberD(rel, ref, hint);
		hint = d;
		return s;
	};
	if (kind === "date") {
		return (rel) => {
			if (!Number.isFinite(rel)) return "";
			return formatIsoDate(rel + ref) ?? number(rel);
		};
	}
	if (kind === "category") {
		const labels = col.categoryLabels ?? [];
		return (rel) => {
			if (!Number.isFinite(rel)) return "";
			const label = labels[Math.round(rel + ref)];
			return label === undefined ? number(rel) : escapeTextCell(label, delimiter);
		};
	}
	return (rel) => (Number.isFinite(rel) ? number(rel) : "");
}

/**
 * @typedef {object} CsvTable
 * @property {string[]} headers
 * @property {DataColumn[]} columns
 * @property {Uint32Array | number} rows Row indices into the columns, or a plain row count for all rows.
 */

/**
 * Row count of a {@link CsvTable}.
 * @param {CsvTable} table
 * @returns {number}
 */
export function csvRowCount(table) {
	return typeof table.rows === "number" ? table.rows : table.rows.length;
}

/**
 * Yields the CSV text in pieces: the BOM plus header first, then one string
 * per `rowsPerChunk` rows. Joining the pieces gives the file; the driver
 * hands them to `Blob` as parts so no single giant string is ever built.
 * @param {CsvTable} table
 * @returns {Generator<string>}
 */
export function* csvChunks(
	table,
	{ delimiter = ",", rowsPerChunk = 2000, bom = true } = {},
) {
	const head = table.headers.map((h) => escapeTextCell(h, delimiter));
	yield (bom ? UTF8_BOM : "") + head.join(delimiter) + CSV_EOL;

	const fmts = table.columns.map((c) => makeCellFormatter(c, delimiter));
	const datas = table.columns.map((c) => c.data);
	const nCols = datas.length;
	const total = csvRowCount(table);
	const idx = typeof table.rows === "number" ? null : table.rows;

	for (let start = 0; start < total; start += rowsPerChunk) {
		const end = Math.min(total, start + rowsPerChunk);
		let out = "";
		for (let r = start; r < end; r++) {
			const row = idx ? idx[r] : r;
			for (let c = 0; c < nCols; c++) {
				if (c > 0) out += delimiter;
				out += fmts[c](datas[c][row]);
			}
			out += CSV_EOL;
		}
		yield out;
	}
}

/**
 * Whole table as one string (small tables and tests).
 * @param {CsvTable} table
 * @param {Parameters<typeof csvChunks>[1]} [options]
 * @returns {string}
 */
export function toCsvString(table, options) {
	let s = "";
	for (const chunk of csvChunks(table, options)) s += chunk;
	return s;
}

/**
 * Every column of a dataset, calculated ones included, in column order.
 * @param {Dataset} ds
 * @returns {CsvTable}
 */
export function datasetCsvTable(ds) {
	return {
		headers: [...ds.columns],
		columns: ds.data,
		rows: Math.min(ds.rowCount, ...ds.data.map((c) => c.data.length)),
	};
}

/**
 * Indices of the rows whose world x (`data[i] + refPoint`) lies within
 * `[min, max]`. x need not be sorted; NaN rows never match.
 * @param {DataColumn} xCol
 * @param {number} min
 * @param {number} max
 * @returns {Uint32Array}
 */
export function selectRowsInRange(xCol, min, max) {
	const data = xCol.data;
	const lo = min - xCol.refPoint;
	const hi = max - xCol.refPoint;
	let count = 0;
	for (let i = 0; i < data.length; i++) {
		const v = data[i];
		if (v >= lo && v <= hi) count++;
	}
	const out = new Uint32Array(count);
	let k = 0;
	for (let i = 0; i < data.length; i++) {
		const v = data[i];
		if (v >= lo && v <= hi) out[k++] = i;
	}
	return out;
}

/**
 * @typedef {object} VisibleCsvTable
 * @property {Dataset} dataset
 * @property {CsvTable} table
 */

/**
 * One table per dataset that has a visible series: the rows inside its
 * x-axis's current range, the x column first, then each plotted column once
 * in series order.
 * @param {{ series: readonly SeriesConfig[]; datasets: readonly Dataset[]; xAxes: readonly XAxisConfig[] }} options
 * @returns {VisibleCsvTable[]}
 */
export function visibleCsvTables({ series, datasets, xAxes }) {
	/** @type {VisibleCsvTable[]} */
	const out = [];
	for (const ds of datasets) {
		const xIdx = getColumnIndex(ds, ds.xAxisColumn);
		const xAxis = getAxisById(/** @type {XAxisConfig[]} */ (xAxes), ds.xAxisId);
		if (xIdx === -1 || !xAxis) continue;
		const colIdxs = [xIdx];
		let plotted = false;
		for (const s of series) {
			if (s.hidden || s.sourceId !== ds.id) continue;
			const i = getColumnIndex(ds, s.yColumn);
			if (i === -1) continue;
			plotted = true;
			if (!colIdxs.includes(i)) colIdxs.push(i);
		}
		if (!plotted) continue;
		out.push({
			dataset: ds,
			table: {
				headers: colIdxs.map((i) => ds.columns[i]),
				columns: colIdxs.map((i) => ds.data[i]),
				rows: selectRowsInRange(ds.data[xIdx], xAxis.min, xAxis.max),
			},
		});
	}
	return out;
}

/**
 * A file name derived from a dataset name: no path separators, no extension doubling.
 * @param {string} datasetName
 * @returns {string}
 */
export function csvFileName(datasetName, suffix = "") {
	const base =
		datasetName
			.replace(/\.(csv|tsv|txt|json|xlsx?)$/i, "")
			// eslint-disable-next-line no-control-regex -- stripping them is the point
			.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "_")
			.trim() || "dataset";
	return `${base}${suffix}.csv`;
}

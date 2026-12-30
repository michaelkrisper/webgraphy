/** @import { ColumnConfigEntry, ParseConfig, ParserResult } from "./parser-types.js" */

/**
 * A column while its file is being read.
 * @typedef {object} OpenColumn
 * @property {number} index in the file
 * @property {string} name
 * @property {ColumnConfigEntry | undefined} config
 * @property {Float64Array} values
 * @property {Map<string, number>} categories
 */

/**
 * The columns of a file but for those to ignore, with room for some rows.
 * @param {string[]} headers
 * @param {ColumnConfigEntry[]} configs
 * @param {number} capacity
 * @returns {OpenColumn[]}
 */
export function openColumns(headers, configs, capacity) {
	const byIndex = new Map(configs.map((config) => [config.index, config]));
	return headers
		.map((header, index) => {
			const config = byIndex.get(index);
			return {
				index,
				name: config?.name || header,
				config,
				values: new Float64Array(config?.type === "ignore" ? 0 : capacity),
				categories: new Map(),
			};
		})
		.filter(({ config }) => config?.type !== "ignore");
}

/**
 * @param {OpenColumn[]} columns
 * @param {number} rowCount
 * @returns {ParserResult}
 */
export const parsedColumns = (columns, rowCount) => ({
	columns: columns.map(({ name }) => name),
	rowCount,
	data: columns.map(({ values }) => values.subarray(0, rowCount)),
	categoricalMaps: columns.map(({ categories }) => categories),
});

/**
 * @param {string} val
 * @param {ParseConfig | null | undefined} config
 * @param {boolean} isComma
 * @param {Map<string, number>} categoricalMap
 * @returns {number}
 */
export function parseValue(val, config, isComma, categoricalMap) {
	if (val === undefined || val === null || val === "") return NaN;

	if (config?.type === "date") {
		return parseDate(val, config.dateFormat);
	}

	if (config?.type === "categorical") {
		if (!categoricalMap.has(val)) {
			categoricalMap.set(val, categoricalMap.size);
		}
		return categoricalMap.get(val) ?? 0;
	}
	return parseNumber(val, isComma);
}

const GROUPED_INT =
	/^[+-]?[1-9]\d{0,2}([.,' \u00a0\u202f\u2019])\d{3}(?:\1\d{3})*(?!\d)/;

/**
 * Drops thousands separators and turns the decimal point into a dot.
 * @param {string} val
 * @param {boolean} isComma
 * @returns {string}
 */
function normalizeNumber(val, isComma) {
	const m = GROUPED_INT.exec(val);
	if (m && m[1] !== (isComma ? "," : ".")) {
		const rest = val.slice(m[0].length);
		if (!(rest[0] === m[1] && /\d/.test(rest[1] ?? ""))) {
			const int = m[0].replaceAll(m[1], "");
			return int + (isComma ? rest.replace(",", ".") : rest);
		}
	}
	return isComma ? val.replace(",", ".") : val;
}

/**
 * Lenient: a unit after the number ("12.5 V", "8 %") is dropped.
 * @param {string} val
 * @param {boolean} isComma
 * @returns {number}
 */
export function parseNumber(val, isComma) {
	// Fast path for the plain numbers nearly every cell holds.
	if (!isComma || !val.includes(".")) {
		const n = Number(isComma ? val.replace(",", ".") : val);
		if (n && Number.isFinite(n)) return n;
	}
	const n = parseFloat(normalizeNumber(val, isComma));
	return Number.isFinite(n) ? n : NaN;
}

const PLAIN_NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?\s*%?$/i;

/**
 * Whether the whole text is one number, unlike {@link parseNumber}.
 * @param {string} val
 * @param {boolean} isComma
 */
export const isNumberText = (val, isComma) =>
	PLAIN_NUMBER.test(normalizeNumber(val, isComma));

/** @typedef {"Y" | "M" | "D" | "h" | "m" | "s"} DateField */

/**
 * @typedef {object} DatePlan
 * @property {{ field: DateField; start: number; width: number }[]} fields
 * @property {boolean} compact No separators ("YYYYMMDD"): fields are read by position.
 */

/** @type {Record<string, DateField>} */
const FIELD_OF = {
	Y: "Y",
	y: "Y",
	M: "M",
	D: "D",
	d: "D",
	H: "h",
	h: "h",
	m: "m",
	s: "s",
};

/** @type {Map<string, DatePlan | null>} */
const datePlanCache = new Map();

/**
 * Null for month names ("MMM"), which only the Date constructor reads.
 * @param {string} format
 * @returns {DatePlan | null}
 */
function getDatePlan(format) {
	let plan = datePlanCache.get(format);
	if (plan !== undefined) return plan;
	const fields = Array.from(
		format.matchAll(/[Yy]+|M+|[Dd]+|[Hh]+|m+|s+/g),
		(m) => ({
			field: FIELD_OF[m[0][0]],
			start: m.index,
			width: m[0].length,
		}),
	);
	plan = format.includes("MMM")
		? null
		: {
				fields,
				compact: fields.some(
					(f, i) => i > 0 && fields[i - 1].start + fields[i - 1].width === f.start,
				),
			};
	datePlanCache.set(format, plan);
	return plan;
}

/** @param {number} c */
const isDigit = (c) => c >= 48 && c <= 57;

// Dates are wall-clock local time, as the axes and tooltips display them:
// every format-driven parse and every date-only string ("2024-03-05", which
// the Date constructor would read as UTC midnight) uses local fields. Strings
// with an explicit offset or "Z" keep it.
const ISO_DATE_ONLY = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/;

/**
 * @param {string} val
 * @param {string} [format]
 * @returns {number}
 */
export function parseDate(val, format) {
	if (!format) {
		const m = ISO_DATE_ONLY.exec(val);
		const month = m?.[2] ? +m[2] : 1;
		const day = m?.[3] ? +m[3] : 1;
		if (m && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
			dateScratch.setFullYear(+m[1], month - 1, day);
			dateScratch.setHours(0, 0, 0, 0);
			return dateScratch.getTime() / 1000;
		}
		const d = new Date(val);
		return d.getTime() / 1000;
	}

	const plan = getDatePlan(format);
	if (!plan) return new Date(val).getTime() / 1000;

	let year = 1970;
	let month = 1;
	let day = 1;
	let hour = 0;
	let min = 0;
	let sec = 0;
	let ms = 0;
	let pos = 0;

	// Fields are the value's digit runs in the format's order, so "5.3.2024"
	// reads like "05.03.2024".
	for (const { field, start, width } of plan.fields) {
		if (plan.compact) pos = start;
		else while (pos < val.length && !isDigit(val.charCodeAt(pos))) pos++;
		const from = pos;
		const to = plan.compact ? start + width : val.length;
		let n = 0;
		while (pos < to && isDigit(val.charCodeAt(pos))) {
			n = n * 10 + val.charCodeAt(pos++) - 48;
		}
		if (pos === from) {
			// A missing time is midnight; without its date a value means nothing.
			if (field === "h" || field === "m" || field === "s") break;
			return /^\d{4}-/.test(val) ? parseDate(val) : NaN;
		}
		if (field === "Y") {
			year = pos - from > 2 ? n : n + (n < 70 ? 2000 : 1900);
		} else if (field === "M") month = n;
		else if (field === "D") day = n;
		else if (field === "h") hour = n;
		else if (field === "m") min = n;
		else {
			sec = n;
			const c = val.charCodeAt(pos);
			if ((c === 46 || c === 44) && isDigit(val.charCodeAt(pos + 1))) {
				const fraction = pos++;
				while (isDigit(val.charCodeAt(pos))) pos++;
				ms = Math.round(Number(`0.${val.slice(fraction + 1, pos)}`) * 1000);
			}
		}
	}

	if ((val.charCodeAt(val.length - 1) | 32) === 109) {
		const half = val.charCodeAt(val.length - 2) | 32;
		if (half === 112 && hour < 12) hour += 12;
		else if (half === 97 && hour === 12) hour = 0;
	}

	if (month < 1 || month > 12 || hour > 24 || min > 59 || sec > 60) return NaN;
	// Resolving a local hour is by far the slowest step, and consecutive rows
	// mostly share it; clocks only change on the hour.
	const hourKey = ((year * 12 + month) * 32 + day) * 25 + hour;
	if (hourKey !== cachedHourKey) {
		dateScratch.setFullYear(year, month - 1, day);
		// Day 31 of a shorter month rolls over instead of failing.
		if (dateScratch.getDate() !== day) return NaN;
		cachedHourMs = dateScratch.setHours(hour, 0, 0, 0);
		cachedHourKey = hourKey;
	}
	return (cachedHourMs + min * 60_000 + sec * 1000 + ms) / 1000;
}

let cachedHourKey = NaN;
let cachedHourMs = 0;
const dateScratch = new Date();

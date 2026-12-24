/**
 * Spreadsheets store dates and times as plain day counts; only the cell's
 * number format tells them from other numbers.
 */

/** @typedef {(value: number) => string} CellFormatter */

const DAY_MS = 86_400_000;
/** 1970-01-01 as a spreadsheet serial day. */
const UNIX_EPOCH_SERIAL = 25569;
/** Days between the 1900 and the 1904 date system. */
const DATE_1904_OFFSET = 1462;

/**
 * ISO text of a date, without the time at midnight. Display formats would be
 * ambiguous (3/5/24).
 * @param {number} ms
 */
function isoText(ms) {
	const date = new Date(ms);
	if (Number.isNaN(date.getTime())) return "";
	return date
		.toISOString()
		.replace("T", " ")
		.replace(/(?: 00:00:00)?\.000Z$|Z$/, "");
}

/**
 * Normalises an ISO date or date-time as stored in a cell; anything else is
 * returned as it is.
 * @param {string} text
 */
export function isoDateText(text) {
	const m = /^(\d{4}-\d\d-\d\d)(?:[T ](\d\d:\d\d(?::\d\d(?:\.\d+)?)?)Z?)?$/.exec(
		text,
	);
	if (!m) return text;
	return isoText(Date.parse(`${m[1]}T${m[2] ?? "00:00"}Z`)) || text;
}

/**
 * The formats a file refers to by number only that show dates or times. The
 * East Asian ones (27-36, 50-58) differ by language; the ones that are a date
 * in one and a time in another (34, 35) are left out.
 * @type {Record<number, string>}
 */
export const BUILTIN_FORMATS = {
	18: "h:mm AM/PM",
	19: "h:mm:ss AM/PM",
	20: "h:mm",
	21: "h:mm:ss",
	32: "h:mm",
	33: "h:mm:ss",
	45: "mm:ss",
	46: "[h]:mm:ss",
	47: "mm:ss.0",
	55: "h:mm",
	56: "h:mm:ss",
};
for (const id of [
	14, 15, 16, 17, 22, 27, 28, 29, 30, 31, 36, 50, 51, 52, 53, 54, 57, 58,
]) {
	BUILTIN_FORMATS[id] = "yyyy-mm-dd";
}

const LITERALS = /"[^"]*"|\\.|[_*]./g;

/**
 * What one section of a number format shows.
 * @param {string} section
 * @returns {"date" | "time" | null}
 */
function kindOf(section) {
	const codes = section
		.replace(LITERALS, "")
		.replace(/\[(?:h+|m+|s+)\]/gi, "s")
		.replace(/\[[^\]]*\]|general|(?<=s)\.0+/gi, "");
	// Digits belong to a number, and its other letters to a unit.
	if (/[0#?]/.test(codes)) return null;
	// Era formats: "e" and "g" are Japanese, "b" is a Buddhist year.
	if (/[dyegb]/i.test(codes)) return "date";
	if (/[hs]/i.test(codes)) return "time";
	return /m/i.test(codes) ? "date" : null;
}

/**
 * @param {number} n
 * @param {number} width
 */
const pad = (n, width) => String(n).padStart(width, "0");

/**
 * Writes times and durations the way the format shows them.
 * @param {string} section
 * @returns {CellFormatter}
 */
function timeFormatter(section) {
	const tokens =
		section.match(
			/"[^"]*"|\\.|[_*].|\[[^\]]*\]|am\/pm|a\/p|h+|m+|s+|\.0+|[^]/gi,
		) ?? [];
	const half = tokens.some((t) => /^a(m\/pm|\/p)$/i.test(t));
	const digits = Math.max(
		0,
		...tokens.filter((t) => /^\.0/.test(t)).map((t) => t.length - 1),
	);
	const scale = 10 ** digits;

	return (value) => {
		const units = Math.round(Math.abs(value) * 86_400 * scale);
		const seconds = Math.floor(units / scale);
		const hour = Math.floor(seconds / 3600) % 24;
		let text = value < 0 && units > 0 ? "-" : "";
		for (const token of tokens) {
			const width = token.length;
			switch (token[0].toLowerCase()) {
				case '"':
					text += token.slice(1, -1);
					break;
				case "\\":
					text += token[1];
					break;
				case "_":
					text += " ";
					break;
				case "*":
					break;
				case "[": {
					const unit = { h: 3600, m: 60, s: 1 }[token[1].toLowerCase()];
					if (unit && /^\[(h+|m+|s+)\]$/i.test(token)) {
						text += pad(Math.floor(seconds / unit), width - 2);
					}
					break;
				}
				case "a":
					if (width === 5) text += hour < 12 ? "AM" : "PM";
					else if (width === 3) text += hour < 12 ? "A" : "P";
					else text += token;
					break;
				case "h":
					text += pad(half ? ((hour + 11) % 12) + 1 : hour, Math.min(width, 2));
					break;
				case "m":
					text += pad(Math.floor(seconds / 60) % 60, Math.min(width, 2));
					break;
				case "s":
					text += pad(seconds % 60, Math.min(width, 2));
					break;
				case ".":
					text += width > 1 ? `.${pad(units % scale, digits)}` : token;
					break;
				default:
					text += token;
			}
		}
		// Formats leave room for a sign or bracket.
		return text.trim();
	};
}

/** For durations that come without a format. */
export const formatDuration = timeFormatter("[hh]:mm:ss");

/**
 * How to write the numbers of cells with this format; null when it shows
 * neither a date nor a time, so the number itself is wanted.
 * @param {string} format
 * @param {boolean} date1904
 * @returns {CellFormatter | null}
 */
export function dateFormatter(format, date1904) {
	for (const section of format.match(/(?:"[^"]*"|\\.|[^;])+/g) ?? []) {
		const kind = kindOf(section);
		if (kind === "time") return timeFormatter(section);
		if (kind === "date") {
			const epoch = UNIX_EPOCH_SERIAL - (date1904 ? DATE_1904_OFFSET : 0);
			return (serial) =>
				isoText(Math.round((serial - epoch) * DAY_MS)) || String(serial);
		}
	}
	return null;
}

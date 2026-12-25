import { createLineDecoder } from "./textEncoding.js";

/** @typedef {"csv" | "json" | "excel" | "session"} ImportFileType */

/** Saved workspaces; opened by `services/session`, not the import dialog. */
export const SESSION_EXTENSION = "webgraphy";

/** @type {Record<string, ImportFileType>} */
const TYPE_BY_EXTENSION = {
	csv: "csv",
	tsv: "csv",
	txt: "csv",
	dat: "csv",
	json: "json",
	xlsx: "excel",
	ods: "excel",
	[SESSION_EXTENSION]: "session",
};

/** Value for the file input's `accept` attribute. */
export const IMPORT_ACCEPT = Object.keys(TYPE_BY_EXTENSION)
	.map((ext) => `.${ext}`)
	.join(",");

/** Enough lines for delimiter/type detection and the preview table. */
export const PREVIEW_HEAD_BYTES = 256 * 1024;
/** Enough of the end to tell whether a column still has the same value. */
export const PREVIEW_TAIL_LENGTH = 16 * 1024;

/**
 * @param {string} name
 * @returns {string}
 */
function extensionOf(name) {
	const dot = name.lastIndexOf(".");
	return dot < 0 ? "" : name.slice(dot + 1).toLowerCase();
}

/**
 * Routes by lower-cased extension; `null` for anything we cannot parse.
 * @param {string} name
 * @returns {ImportFileType | null}
 */
export function importFileType(name) {
	const ext = extensionOf(name);
	// Not readable, but the workbook reader's error says what to do about it.
	if (ext === "xls") return "excel";
	return TYPE_BY_EXTENSION[ext] ?? null;
}

/**
 * @param {string} name
 * @returns {string | undefined}
 */
export function defaultDelimiterFor(name) {
	return extensionOf(name) === "tsv" ? "\t" : undefined;
}

/**
 * Reads at most `maxBytes` from the start of `file`, cut back to the last
 * complete line when the file is larger, so the preview never shows a partial
 * row (or a code point split by the byte slice). `tail` are then the last lines.
 * @param {Blob} file
 * @returns {Promise<{ text: string; truncated: boolean; tail: string }>}
 */
export async function readTextHead(file, maxBytes = PREVIEW_HEAD_BYTES) {
	const truncated = file.size > maxBytes;
	const head = truncated ? file.slice(0, maxBytes) : file;
	const bytes = new Uint8Array(await head.arrayBuffer());
	const decode = createLineDecoder();
	if (!truncated) return { text: decode(bytes, true), truncated, tail: "" };
	const lines = decode(bytes, false);
	const cut = lines.lastIndexOf("\n");
	const end = new Uint8Array(
		await file.slice(-PREVIEW_TAIL_LENGTH).arrayBuffer(),
	);
	return {
		text: cut > 0 ? lines.slice(0, cut) : lines || decode(undefined, true),
		truncated,
		tail: createLineDecoder()(end.subarray(end.indexOf(10) + 1), true),
	};
}

/**
 * What spreadsheets put on the clipboard: tab-separated lines. Needs a second
 * row as well, since a lone line is nothing to plot.
 * @param {string} text
 * @returns {boolean}
 */
export function isTabularText(text) {
	const [first, second] = text.replace(/^[\r\n]+/, "").split("\n", 2);
	return !!second && first.includes("\t") && second.includes("\t");
}

/**
 * Wraps pasted text as a `.tsv` file so it takes the normal import path.
 * @param {string} text
 * @returns {File}
 */
export function pastedDataFile(text, now = new Date()) {
	const hhmm = [now.getHours(), now.getMinutes()]
		.map((n) => String(n).padStart(2, "0"))
		.join(":");
	return new File([text], `Pasted data (${hhmm}).tsv`, {
		type: "text/tab-separated-values",
	});
}

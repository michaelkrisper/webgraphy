import { createLineDecoder } from "./textEncoding";

export type ImportFileType = "csv" | "json" | "excel" | "session";

/** Saved workspaces; opened by `services/session`, not the import dialog. */
export const SESSION_EXTENSION = "webgraphy";

const TYPE_BY_EXTENSION: Record<string, ImportFileType> = {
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

function extensionOf(name: string): string {
	const dot = name.lastIndexOf(".");
	return dot < 0 ? "" : name.slice(dot + 1).toLowerCase();
}

/** Routes by lower-cased extension; `null` for anything we cannot parse. */
export function importFileType(name: string): ImportFileType | null {
	const ext = extensionOf(name);
	// Not readable, but the workbook reader's error says what to do about it.
	if (ext === "xls") return "excel";
	return TYPE_BY_EXTENSION[ext] ?? null;
}

export function defaultDelimiterFor(name: string): string | undefined {
	return extensionOf(name) === "tsv" ? "\t" : undefined;
}

/**
 * Reads at most `maxBytes` from the start of `file`, cut back to the last
 * complete line when the file is larger, so the preview never shows a partial
 * row (or a code point split by the byte slice).
 */
export async function readTextHead(
	file: Blob,
	maxBytes = PREVIEW_HEAD_BYTES,
): Promise<{ text: string; truncated: boolean }> {
	const truncated = file.size > maxBytes;
	const head = truncated ? file.slice(0, maxBytes) : file;
	const bytes = new Uint8Array(await head.arrayBuffer());
	const decode = createLineDecoder();
	if (!truncated) return { text: decode(bytes, true), truncated };
	const lines = decode(bytes, false);
	const cut = lines.lastIndexOf("\n");
	return {
		text: cut > 0 ? lines.slice(0, cut) : lines || decode(undefined, true),
		truncated,
	};
}

/**
 * What spreadsheets put on the clipboard: tab-separated lines. Needs a second
 * row as well, since a lone line is nothing to plot.
 */
export function isTabularText(text: string): boolean {
	const [first, second] = text.replace(/^[\r\n]+/, "").split("\n", 2);
	return !!second && first.includes("\t") && second.includes("\t");
}

/** Wraps pasted text as a `.tsv` file so it takes the normal import path. */
export function pastedDataFile(text: string, now = new Date()): File {
	const hhmm = [now.getHours(), now.getMinutes()]
		.map((n) => String(n).padStart(2, "0"))
		.join(":");
	return new File([text], `Pasted data (${hhmm}).tsv`, {
		type: "text/tab-separated-values",
	});
}

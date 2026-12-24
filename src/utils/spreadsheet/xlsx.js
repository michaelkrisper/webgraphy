import { hasEntry, readText } from "./zip.js";
import { BUILTIN_FORMATS, dateFormatter, isoDateText } from "./numberFormat.js";
import { csvCell, MAX_COLUMNS, SheetRows } from "./sheetRows.js";
import { XmlReader } from "./xml.js";

/**
 * @typedef {import("./zip.js").Zip} Zip
 * @typedef {import("./numberFormat.js").CellFormatter} CellFormatter
 * @typedef {{ strings: string[], formats: (CellFormatter | null)[] }} Shared
 */

/**
 * Calls `visit` on every tag of a file until it returns false.
 * @param {Zip} zip
 * @param {string} path
 * @param {(xml: XmlReader) => boolean | void} visit
 */
async function forEachTag(zip, path, visit) {
	const xml = new XmlReader();
	for await (const piece of readText(zip, path)) {
		xml.feed(piece);
		while (xml.next()) if (visit(xml) === false) return;
	}
}

/**
 * The files that `path` refers to.
 * @param {Zip} zip
 * @param {string} path
 */
async function readRelations(zip, path) {
	const slash = path.lastIndexOf("/") + 1;
	/** @type {{ id: string, type: string, path: string }[]} */
	const relations = [];
	await forEachTag(
		zip,
		`${path.slice(0, slash)}_rels/${path.slice(slash)}.rels`,
		(xml) => {
			if (xml.name !== "Relationship" || !xml.opens) return;
			if (xml.attr("TargetMode") === "External") return;
			const target = xml.attr("Target") ?? "";
			relations.push({
				id: xml.attr("Id") ?? "",
				type: xml.attr("Type")?.split("/").at(-1) ?? "",
				path: decodeURIComponent(
					new URL(target, `file:///${path}`).pathname.slice(1),
				),
			});
		},
	);
	return relations;
}

/**
 * Text of a cell. Characters XML cannot hold are written as `_x000D_`.
 * @param {string} text
 */
const unescapeText = (text) =>
	text
		.replace(/_x([\da-f]{4})_/gi, (_, hex) =>
			String.fromCharCode(Number.parseInt(hex, 16)),
		)
		.replaceAll("\r\n", "\n");

/**
 * Reads `<t>` parts, which may be runs of rich text, into one string. Phonetic
 * guides (`<rPh>`) are not part of the text.
 */
class TextRuns {
	#text = "";
	#phonetic = false;

	/** @param {XmlReader} xml */
	visit(xml) {
		if (xml.name === "rPh") this.#phonetic = !xml.closes;
		else if (xml.name === "t" && !xml.opens && !this.#phonetic) {
			this.#text += xml.text();
		}
	}

	take() {
		const text = csvCell(unescapeText(this.#text));
		this.#text = "";
		return text;
	}
}

/**
 * @param {Zip} zip
 * @param {string} path
 */
async function readSharedStrings(zip, path) {
	/** @type {string[]} */
	const strings = [];
	const runs = new TextRuns();
	await forEachTag(zip, path, (xml) => {
		if (xml.name === "si") {
			if (xml.closes) strings.push(runs.take());
		} else runs.visit(xml);
	});
	return strings;
}

/**
 * How to write the numbers of each cell style, by its index.
 * @param {Zip} zip
 * @param {string} path
 * @param {boolean} date1904
 */
async function readFormats(zip, path, date1904) {
	/** @type {(CellFormatter | null)[]} */
	const formats = [];
	/** @type {Record<string, string>} */
	const codes = { ...BUILTIN_FORMATS };
	let inCellFormats = false;
	await forEachTag(zip, path, (xml) => {
		if (xml.name === "cellXfs") inCellFormats = !xml.closes;
		if (!xml.opens) return;
		if (xml.name === "numFmt") {
			codes[xml.attr("numFmtId") ?? ""] = xml.attr("formatCode") ?? "";
		} else if (xml.name === "xf" && inCellFormats) {
			const code = codes[xml.attr("numFmtId") ?? ""];
			formats.push(code ? dateFormatter(code, date1904) : null);
		}
	});
	return formats;
}

/**
 * Row and column of "B12", counted from 0; -1 for a part that is missing.
 * @param {string} ref
 */
function parseRef(ref) {
	let column = 0;
	let i = 0;
	for (; i < ref.length; i++) {
		const letter = (ref.charCodeAt(i) | 32) - 96;
		if (letter < 1 || letter > 26) break;
		column = column * 26 + letter;
	}
	return {
		row: (Number.parseInt(ref.slice(i), 10) || 0) - 1,
		column: column - 1,
	};
}

/**
 * @param {string} type the cell's `t` attribute
 * @param {string} value
 * @param {CellFormatter | null | undefined} format
 * @param {string[]} strings
 */
function cellCsv(type, value, format, strings) {
	switch (type) {
		case "s":
			return strings[Number(value)] ?? "";
		case "n": {
			const n = Number(value);
			if (value === "" || Number.isNaN(n)) return csvCell(value);
			return format ? csvCell(format(n)) : String(n);
		}
		case "b":
			return value === "1" || value === "true" ? "TRUE" : "FALSE";
		case "d":
			return csvCell(isoDateText(value));
		default:
			return csvCell(unescapeText(value));
	}
}

/**
 * @param {Zip} zip
 * @param {string} path
 * @param {Shared} shared
 */
async function readSheet(zip, path, { strings, formats }) {
	const rows = new SheetRows();
	const runs = new TextRuns();
	/** @type {string[]} */
	let cells = [];
	let row = -1;
	let column = -1;
	let type = "";
	let style = "";
	let value = "";
	let inline = false;

	await forEachTag(zip, path, (xml) => {
		switch (xml.name) {
			case "c":
				if (xml.opens) {
					// Some programs leave the address out, or write a wrong one.
					const { column: at } = parseRef(xml.attr("r") ?? "");
					column = at < 0 ? column + 1 : at;
					type = xml.attr("t") ?? "n";
					style = xml.attr("s") ?? "";
					value = "";
				} else if (value !== "" && column < MAX_COLUMNS) {
					while (cells.length < column) cells.push("");
					cells[column] = inline
						? value
						: cellCsv(type, value, formats[Number(style)], strings);
				}
				inline = false;
				break;
			case "v":
				if (!xml.opens) value = xml.text();
				break;
			case "is":
				if (!xml.opens) {
					value = runs.take();
					inline = true;
				}
				break;
			case "row":
				if (xml.opens) {
					row = Number(xml.attr("r") ?? row + 2) - 1;
					column = -1;
					cells = [];
				}
				if (xml.closes) rows.add(row, cells);
				break;
			case "dimension": {
				// A lone "A1" is what streaming writers put before they know.
				const ref = xml.attr("ref") ?? "";
				if (xml.opens && /^[A-Z]+\d+:/i.test(ref)) {
					const start = parseRef(ref);
					rows.startAt(start.row, start.column);
				}
				break;
			}
			case "sheetData":
				return !xml.closes;
			default:
				runs.visit(xml);
		}
	});
	return rows;
}

/**
 * Opens an Office Open XML workbook. Sheets are read on demand.
 * @param {Zip} zip
 * @returns {Promise<import("./workbook.js").SheetSource>}
 */
export async function openXlsx(zip) {
	const path =
		(await readRelations(zip, "")).find((r) => r.type === "officeDocument")
			?.path ?? "xl/workbook.xml";
	if (path.endsWith(".bin")) {
		throw new Error(
			"The binary .xlsb format is not supported. Save the workbook as .xlsx and import that instead.",
		);
	}
	const relations = await readRelations(zip, path);
	/** @type {{ name: string, path: string | undefined }[]} */
	const sheets = [];
	let date1904 = false;
	await forEachTag(zip, path, (xml) => {
		if (!xml.opens) return;
		if (xml.name === "workbookPr") {
			// Newer versions add a second one, without this setting.
			date1904 ||= /^(1|true)$/.test(xml.attr("date1904") ?? "");
		} else if (xml.name === "sheet") {
			const id = xml.attr("id");
			const part = relations.find((r) => r.id === id);
			// The others are charts, macros and dialogs.
			if (!id || (part && part.type !== "worksheet")) return;
			sheets.push({
				name: unescapeText(xml.attr("name") ?? ""),
				path: part?.path,
			});
		}
	});

	/** @param {string} type */
	const partPath = (type) => relations.find((r) => r.type === type)?.path ?? "";
	const shared = {
		strings: await readSharedStrings(zip, partPath("sharedStrings")),
		formats: await readFormats(zip, partPath("styles"), date1904),
	};
	return {
		names: sheets.map((s) => s.name),
		async read(index) {
			const sheet = sheets[index];
			if (!sheet.path || !hasEntry(zip, sheet.path)) {
				throw new Error(`Sheet "${sheet.name}" is missing from the file.`);
			}
			return readSheet(zip, sheet.path, shared);
		},
	};
}

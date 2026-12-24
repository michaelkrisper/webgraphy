import { formatDuration, isoDateText } from "./numberFormat.js";
import { csvCell, MAX_COLUMNS, SheetRows } from "./sheetRows.js";
import { XmlReader } from "./xml.js";
import { passwordProtected, readText } from "./zip.js";

/** @typedef {import("./zip.js").Zip} Zip */

/** What other files, linked in formulas, held when last seen. */
const LINKED_SHEET = /^'\w+:\/\/.*'#/;
/**
 * No duration in days is that long (27 years): it is a date of which the cell
 * shows only the time.
 */
const MIN_DATE = 10_000;

/**
 * "PT12H30M00.5S" as days; durations carry no date part.
 * @param {string} text
 */
function parseDuration(text) {
	const m = /^(-?)P(?:(\d+)D)?T(?:(\d+)H)?(?:(\d+)M)?(?:([\d.]+)S)?$/.exec(text);
	if (!m) return NaN;
	const [, sign, d = 0, h = 0, min = 0, s = 0] = m;
	const seconds = ((+d * 24 + +h) * 60 + +min) * 60 + +s;
	return (sign ? -seconds : seconds) / 86_400;
}

/**
 * The cell's value as its opening tag states it; undefined for text, which
 * follows in paragraphs.
 * @param {XmlReader} xml
 */
function typedValue(xml) {
	switch (xml.attr("office:value-type")) {
		case "float":
		case "percentage":
		case "currency":
			return String(Number(xml.attr("office:value")));
		case "date":
			return isoDateText(xml.attr("office:date-value") ?? "");
		case "time": {
			const text = xml.attr("office:time-value") ?? "";
			const days = parseDuration(text);
			if (Number.isNaN(days)) return text;
			return formatDuration(days < MIN_DATE ? days : days % 1);
		}
		case "boolean":
			return /^(false|0)$/.test(xml.attr("office:boolean-value") ?? "")
				? "FALSE"
				: "TRUE";
		default:
			return xml.attr("office:string-value");
	}
}

/**
 * Opens an OpenDocument spreadsheet. All sheets share one XML file, so they
 * are read together.
 * @param {Zip} zip
 * @returns {Promise<import("./workbook.js").SheetSource>}
 */
export async function openOds(zip) {
	for await (const piece of readText(zip, "META-INF/manifest.xml")) {
		if (piece.includes("encryption-data")) throw passwordProtected();
	}

	/** @type {string[]} */
	const names = [];
	/** @type {SheetRows[]} */
	const sheets = [];
	/** @type {string[]} */
	let cells = [];
	let row = 0;
	let rowRepeat = 1;
	let column = 0;
	let cellRepeat = 1;
	/** @type {string | undefined} */
	let value;
	/** @type {string[]} */
	let paragraphs = [];
	let text = "";
	// Elements open inside the cell. Only its direct paragraphs are its text:
	// those of comments and drawings sit deeper.
	let depth = -1;
	let inText = false;

	/** @param {XmlReader} xml */
	const visitCellContent = (xml) => {
		if (inText) {
			text += xml.text().replace(/[ \t\r\n]+/g, " ");
			if (xml.opens) {
				if (xml.name === "s") text += " ".repeat(Number(xml.attr("c") ?? 1));
				else if (xml.name === "tab") text += "\t";
				else if (xml.name === "line-break") text += "\n";
			}
		}
		if (depth === (xml.opens ? 0 : 1) && xml.name === "p") {
			inText = !xml.closes;
			if (xml.closes) {
				paragraphs.push(text);
				text = "";
			}
		}
		if (xml.opens !== xml.closes) depth += xml.opens ? 1 : -1;
	};

	const xml = new XmlReader();
	for await (const piece of readText(zip, "content.xml")) {
		xml.feed(piece);
		while (xml.next()) {
			if (depth > 0 || (depth === 0 && xml.opens)) {
				visitCellContent(xml);
				continue;
			}
			switch (xml.name) {
				case "table":
					if (xml.opens) {
						names.push(xml.attr("table:name") ?? "");
						sheets.push(new SheetRows());
						row = 0;
					}
					if (xml.closes && LINKED_SHEET.test(names.at(-1) ?? "")) {
						names.pop();
						sheets.pop();
					}
					break;
				case "table-row":
					if (xml.opens) {
						rowRepeat = Number(xml.attr("table:number-rows-repeated") ?? 1);
						column = 0;
						cells = [];
					}
					if (xml.closes) {
						sheets.at(-1)?.add(row, cells, rowRepeat);
						row += rowRepeat;
					}
					break;
				case "table-cell":
				case "covered-table-cell":
					if (xml.opens) {
						cellRepeat = Number(xml.attr("table:number-columns-repeated") ?? 1);
						value = typedValue(xml);
						paragraphs = [];
						depth = 0;
					}
					if (xml.closes) {
						depth = -1;
						const cell =
							xml.name === "table-cell" ? csvCell(value || paragraphs.join("\n")) : "";
						if (cell && column < MAX_COLUMNS) {
							while (cells.length < column) cells.push("");
							const end = Math.min(column + cellRepeat, MAX_COLUMNS);
							for (let c = column; c < end; c++) cells[c] = cell;
						}
						column += cellRepeat;
					}
					break;
			}
		}
	}
	return { names, read: async (index) => sheets[index] };
}

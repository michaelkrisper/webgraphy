import { openOds } from "./ods.js";
import { openXlsx } from "./xlsx.js";
import { hasEntry, openZip, passwordProtected } from "./zip.js";

/**
 * @typedef {object} SheetSource
 * @property {string[]} names in workbook order, hidden sheets included
 * @property {(index: number) => Promise<import("./sheetRows.js").SheetRows>} read
 */

/** @param {Uint8Array} bytes @param {number[]} signature */
const startsWith = (bytes, signature) =>
	signature.every((byte, i) => bytes[i] === byte);

/**
 * Opens an .xlsx or .ods file.
 * @param {Uint8Array<ArrayBuffer>} bytes
 * @returns {Promise<SheetSource>}
 */
export async function openWorkbook(bytes) {
	if (startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0])) {
		// The container of .xls files, and of .xlsx files with a password.
		if (new TextDecoder("utf-16le").decode(bytes).includes("EncryptedPackage")) {
			throw passwordProtected();
		}
		throw new Error(
			"The old .xls format is not supported. Save the workbook as .xlsx and import that instead.",
		);
	}
	if (startsWith(bytes, [0x50, 0x4b])) {
		const zip = openZip(bytes);
		if (hasEntry(zip, "content.xml") || hasEntry(zip, "mimetype")) {
			return openOds(zip);
		}
		if (hasEntry(zip, "[Content_Types].xml")) return openXlsx(zip);
	}
	throw new Error(
		"This is not an .xlsx or .ods workbook. Save it as .xlsx in your spreadsheet program and import that instead.",
	);
}

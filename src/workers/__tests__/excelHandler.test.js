import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
	ods,
	sheetRows,
	xlsx,
} from "../../utils/spreadsheet/__tests__/fixtures.js";
import {
	handleExcelRequest,
	MAX_WORKBOOK_BYTES,
	PREVIEW_ROWS,
} from "../excelHandler.js";

async function workbookFile(sheets) {
	const bytes = await xlsx({
		sheets: Object.fromEntries(
			Object.entries(sheets).map(([name, rows]) => [name, sheetRows(rows)]),
		),
	});
	return new File([bytes], "book.xlsx");
}

let nextId = 1;
const send = (req) => handleExcelRequest({ ...req, id: nextId++ });

async function openBook(file) {
	const res = await send({ action: "open", file });
	assert.equal(res.type, "success");
	return res;
}

describe("handleExcelRequest", () => {
	const twoSheets = () =>
		workbookFile({
			First: [
				["A", "B"],
				[1, 2],
			],
			Second: [
				["C", "D"],
				[3, 4],
			],
		});

	it("opens a workbook, lists sheets and previews the first", async () => {
		const res = await openBook(await twoSheets());
		assert.partialDeepStrictEqual(res, {
			sheets: ["First", "Second"],
			selectedSheet: "First",
			preview: "A,B\n1,2",
			previewTruncated: false,
		});
		assert.equal(typeof res.bookId, "number");
	});

	it("switches sheets any number of times without re-sending the file", async () => {
		const { bookId } = await openBook(await twoSheets());
		for (const [sheetName, preview] of [
			["Second", "C,D\n3,4"],
			["First", "A,B\n1,2"],
			["Second", "C,D\n3,4"],
		]) {
			const res = await send({
				action: "preview",
				bookId: bookId,
				sheetName,
			});
			assert.partialDeepStrictEqual(res, {
				type: "success",
				selectedSheet: sheetName,
				preview,
			});
		}
	});

	it("limits the preview to the first rows but exports the whole sheet", async () => {
		const rows = [["n"]];
		for (let i = 0; i < PREVIEW_ROWS + 20; i++) rows.push([i]);
		const { bookId, preview, previewTruncated, previewTail } = await openBook(
			await workbookFile({ Big: rows }),
		);
		assert.equal(previewTruncated, true);
		assert.equal(preview?.split("\n").length, PREVIEW_ROWS);
		assert.equal(previewTail?.split("\n").at(-1), String(PREVIEW_ROWS + 19));

		const res = await send({
			action: "csv",
			bookId: bookId,
			sheetName: "Big",
		});
		assert.ok(res.csv instanceof Blob);
		const lines = (await res.csv.text()).split("\n");
		assert.equal(lines.length, PREVIEW_ROWS + 21);
		assert.equal(lines.at(-1), String(PREVIEW_ROWS + 19));
	});

	it("replies with an error for an unknown sheet or an empty sheet name", async () => {
		const { bookId } = await openBook(await twoSheets());
		for (const sheetName of ["Nope", "", "__proto__", "constructor"]) {
			const res = await send({
				action: "preview",
				bookId: bookId,
				sheetName,
			});
			assert.equal(res.type, "error");
			assert.ok(res.error.includes("not found"));
		}
	});

	it("frees the workbook on close", async () => {
		const { bookId } = await openBook(await twoSheets());
		assert.equal(
			(await send({ action: "close", bookId: bookId })).type,
			"success",
		);
		const res = await send({
			action: "csv",
			bookId: bookId,
			sheetName: "First",
		});
		assert.equal(res.type, "error");
		assert.ok(res.error.includes("no longer loaded"));
	});

	it("refuses files above the size limit before reading them", async () => {
		const file = new File(["x"], "huge.xlsx");
		Object.defineProperty(file, "size", { value: MAX_WORKBOOK_BYTES + 1 });
		const res = await send({ action: "open", file });
		assert.equal(res.type, "error");
		assert.match(res.error, /too large/);
	});

	it("replies with an error for unknown actions instead of staying silent", async () => {
		const res = await send({ action: "bogus" });
		assert.equal(res.type, "error");
		assert.equal(res.id, nextId - 1);
	});

	it("previews an empty sheet as empty text instead of failing", async () => {
		const res = await openBook(await workbookFile({ Empty: [] }));
		assert.deepEqual(res.sheets, ["Empty"]);
		assert.equal(res.preview, "");
		assert.equal(res.previewTruncated, false);
	});

	it("opens .ods files as well", async () => {
		const bytes = await ods({
			S: '<table:table-row><table:table-cell office:value-type="float" office:value="7"/></table:table-row>',
		});
		const res = await openBook(new File([bytes], "book.ods"));
		assert.partialDeepStrictEqual(res, { sheets: ["S"], preview: "7" });
	});

	it("replies with an error for a file it cannot read", async () => {
		for (const bytes of [
			new TextEncoder().encode("a,b"),
			await xlsx({ sheets: {} }),
			await xlsx({
				sheets: { S: "" },
				files: { "xl/_rels/workbook.xml.rels": "<Relationships/>" },
			}),
		]) {
			const res = await send({ action: "open", file: new File([bytes], "b") });
			assert.equal(res.type, "error");
			assert.match(res.error, /not an|no sheets|is missing/);
		}
	});
});

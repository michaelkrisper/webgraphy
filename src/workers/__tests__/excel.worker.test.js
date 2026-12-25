import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
	ods,
	sheetRows,
	xlsx,
} from "../../utils/spreadsheet/__tests__/fixtures.js";
import {
	closeBook,
	MAX_WORKBOOK_BYTES,
	openBook,
	PREVIEW_ROWS,
	previewSheet,
	sheetCsv,
} from "../excel.worker.js";

async function workbookFile(sheets) {
	const bytes = await xlsx({
		sheets: Object.fromEntries(
			Object.entries(sheets).map(([name, rows]) => [name, sheetRows(rows)]),
		),
	});
	return new File([bytes], "book.xlsx");
}

describe("the excel worker", () => {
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
		assert.deepEqual(await openBook(await twoSheets()), {
			sheets: ["First", "Second"],
			preview: "A,B\n1,2",
			previewTruncated: false,
			previewTail: "",
		});
	});

	it("switches sheets any number of times", async () => {
		await openBook(await twoSheets());
		for (const [name, preview] of [
			["Second", "C,D\n3,4"],
			["First", "A,B\n1,2"],
			["Second", "C,D\n3,4"],
		])
			assert.equal((await previewSheet(name)).preview, preview);
	});

	it("limits the preview to the first rows but exports the whole sheet", async () => {
		const rows = [["n"]];
		for (let i = 0; i < PREVIEW_ROWS + 20; i++) rows.push([i]);
		const { preview, previewTruncated, previewTail } = await openBook(
			await workbookFile({ Big: rows }),
		);
		assert.equal(previewTruncated, true);
		assert.equal(preview.split("\n").length, PREVIEW_ROWS);
		assert.equal(previewTail.split("\n").at(-1), String(PREVIEW_ROWS + 19));

		const lines = (await (await sheetCsv("Big")).text()).split("\n");
		assert.equal(lines.length, PREVIEW_ROWS + 21);
		assert.equal(lines.at(-1), String(PREVIEW_ROWS + 19));
	});

	it("fails for an unknown sheet or an empty sheet name", async () => {
		await openBook(await twoSheets());
		for (const name of ["Nope", "", "__proto__", "constructor"])
			await assert.rejects(previewSheet(name), /not found/);
	});

	it("forgets the workbook when it is closed or another one is opened", async () => {
		await openBook(await twoSheets());
		await openBook(await workbookFile({ First: [["other"]] }));
		assert.equal(await (await sheetCsv("First")).text(), "other");
		await assert.rejects(sheetCsv("Second"), /not found/);
		closeBook();
		await assert.rejects(sheetCsv("First"), /no longer loaded/);
	});

	it("refuses files above the size limit before reading them", async () => {
		const file = new File(["x"], "huge.xlsx");
		Object.defineProperty(file, "size", { value: MAX_WORKBOOK_BYTES + 1 });
		await assert.rejects(openBook(file), /too large/);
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

	it("fails for a file it cannot read", async () => {
		for (const bytes of [
			new TextEncoder().encode("a,b"),
			await xlsx({ sheets: {} }),
			await xlsx({
				sheets: { S: "" },
				files: { "xl/_rels/workbook.xml.rels": "<Relationships/>" },
			}),
		])
			await assert.rejects(
				openBook(new File([bytes], "b")),
				/not an|no sheets|is missing/,
			);
	});
});

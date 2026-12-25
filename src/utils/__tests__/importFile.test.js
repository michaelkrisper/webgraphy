import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
	defaultDelimiterFor,
	IMPORT_ACCEPT,
	importFileType,
	isTabularText,
	pastedDataFile,
	readTextHead,
} from "../importFile.js";

describe("importFileType", () => {
	for (const [name, type] of [
		["data.csv", "csv"],
		["DATA.CSV", "csv"],
		["data.tsv", "csv"],
		["notes.TXT", "csv"],
		["log.dat", "csv"],
		["data.json", "json"],
		["Data.Json", "json"],
		["book.xlsx", "excel"],
		["book.XLSX", "excel"],
		["book.ods", "excel"],
		["archive.tar.csv", "csv"],
		["work.webgraphy", "session"],
		["Work.WebGraphy", "session"],
	])
		it(`${name} -> ${type}`, () => {
			assert.equal(importFileType(name), type);
		});

	for (const name of ["image.png", "README", "csv", "data.csv.bak", ""])
		it(`rejects ${name}`, () => {
			assert.equal(importFileType(name), null);
		});

	it("routes .xls to the workbook reader for its error, without offering it", () => {
		assert.equal(importFileType("book.XLS"), "excel");
		assert.ok(!IMPORT_ACCEPT.split(",").includes(".xls"));
	});

	it("lists every routed extension in the accept string", () => {
		for (const ext of IMPORT_ACCEPT.split(",")) {
			assert.notEqual(importFileType(`x${ext}`), null);
		}
	});
});

describe("defaultDelimiterFor", () => {
	it("defaults .tsv to tab only", () => {
		assert.equal(defaultDelimiterFor("a.TSV"), "\t");
		assert.equal(defaultDelimiterFor("a.csv"), undefined);
	});
});

describe("readTextHead", () => {
	it("returns small files whole", async () => {
		const res = await readTextHead(new Blob(["a,b\n1,2\n"]), 64);
		assert.deepEqual(res, { text: "a,b\n1,2\n", truncated: false, tail: "" });
	});

	it("cuts large files back to the last complete line", async () => {
		const res = await readTextHead(new Blob(["a,b\n1,2\n3,4\n5,6"]), 10);
		assert.deepEqual(res, {
			text: "a,b\n1,2",
			truncated: true,
			tail: "1,2\n3,4\n5,6",
		});
	});

	it("drops a multi-byte character split by the byte slice", async () => {
		const res = await readTextHead(new Blob(["x\näää"]), 4);
		assert.deepEqual(res, { text: "x", truncated: true, tail: "äää" });
	});

	it("reads Windows-1252", async () => {
		const bytes = Uint8Array.from("t;\u00b0C\n1;2", (c) => c.charCodeAt(0));
		assert.equal((await readTextHead(new Blob([bytes]))).text, "t;°C\n1;2");
	});

	it("keeps the slice when it holds no line break", async () => {
		const res = await readTextHead(new Blob(["abcdefgh"]), 4);
		assert.deepEqual(res, { text: "abcd", truncated: true, tail: "abcdefgh" });
	});
});

describe("isTabularText", () => {
	for (const [text, expected] of [
		["Time\tValue\n1\t2", true],
		["Time\tValue\r\n1\t2\r\n", true],
		["\n\nA\tB\n1\t2", true],
		["1\t2\n3\t4", true],
		["\tA\n1\t2", true],
		["A\tB", false],
		["A\tB\n", false],
		["hello world", false],
		["a,b\n1,2", false],
		["one\ntwo\nthree", false],
		["", false],
	])
		it(`${text} -> ${expected}`, () => {
			assert.equal(isTabularText(text), expected);
		});
});

describe("pastedDataFile", () => {
	it("names the file with the paste time and routes it as tab-delimited", async () => {
		const file = pastedDataFile("A\tB\n1\t2", new Date(2026, 4, 3, 7, 5));
		assert.equal(file.name, "Pasted data (07:05).tsv");
		assert.equal(importFileType(file.name), "csv");
		assert.equal(defaultDelimiterFor(file.name), "\t");
		assert.equal(await file.text(), "A\tB\n1\t2");
	});
});

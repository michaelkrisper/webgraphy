import { describe, expect, it } from "vitest";
import {
	defaultDelimiterFor,
	IMPORT_ACCEPT,
	importFileType,
	isTabularText,
	pastedDataFile,
	readTextHead,
} from "../importFile";

describe("importFileType", () => {
	it.each([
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
	])("%s -> %s", (name, type) => {
		expect(importFileType(name)).toBe(type);
	});

	it.each(["image.png", "README", "csv", "data.csv.bak", ""])(
		"rejects %j",
		(name) => {
			expect(importFileType(name)).toBeNull();
		},
	);

	it("routes .xls to the workbook reader for its error, without offering it", () => {
		expect(importFileType("book.XLS")).toBe("excel");
		expect(IMPORT_ACCEPT.split(",")).not.toContain(".xls");
	});

	it("lists every routed extension in the accept string", () => {
		for (const ext of IMPORT_ACCEPT.split(",")) {
			expect(importFileType(`x${ext}`)).not.toBeNull();
		}
	});
});

describe("defaultDelimiterFor", () => {
	it("defaults .tsv to tab only", () => {
		expect(defaultDelimiterFor("a.TSV")).toBe("\t");
		expect(defaultDelimiterFor("a.csv")).toBeUndefined();
	});
});

describe("readTextHead", () => {
	it("returns small files whole", async () => {
		const res = await readTextHead(new Blob(["a,b\n1,2\n"]), 64);
		expect(res).toEqual({ text: "a,b\n1,2\n", truncated: false });
	});

	it("cuts large files back to the last complete line", async () => {
		const res = await readTextHead(new Blob(["a,b\n1,2\n3,4\n5,6"]), 10);
		expect(res).toEqual({ text: "a,b\n1,2", truncated: true });
	});

	it("drops a multi-byte character split by the byte slice", async () => {
		const res = await readTextHead(new Blob(["x\näää"]), 4);
		expect(res).toEqual({ text: "x", truncated: true });
	});

	it("reads Windows-1252", async () => {
		const bytes = Uint8Array.from("t;\u00b0C\n1;2", (c) => c.charCodeAt(0));
		expect((await readTextHead(new Blob([bytes]))).text).toBe("t;°C\n1;2");
	});

	it("keeps the slice when it holds no line break", async () => {
		const res = await readTextHead(new Blob(["abcdefgh"]), 4);
		expect(res).toEqual({ text: "abcd", truncated: true });
	});
});

describe("isTabularText", () => {
	it.each([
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
	])("%j -> %s", (text, expected) => {
		expect(isTabularText(text)).toBe(expected);
	});
});

describe("pastedDataFile", () => {
	it("names the file with the paste time and routes it as tab-delimited", async () => {
		const file = pastedDataFile("A\tB\n1\t2", new Date(2026, 4, 3, 7, 5));
		expect(file.name).toBe("Pasted data (07:05).tsv");
		expect(importFileType(file.name)).toBe("csv");
		expect(defaultDelimiterFor(file.name)).toBe("\t");
		expect(await file.text()).toBe("A\tB\n1\t2");
	});
});

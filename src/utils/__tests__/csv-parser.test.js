import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { joinQuotedLines, parseCSV, splitCSVLine } from "../csv-parser.js";

// Helper to create a mock File with a working stream() method
function createMockFile(content, name = "test.csv") {
	const encoder = new TextEncoder();

	// We simulate chunking by splitting lines
	const lines = content.split("\n");
	const chunks = lines.map((line, idx) =>
		encoder.encode(line + (idx < lines.length - 1 ? "\n" : "")),
	);

	return {
		name,
		stream: () => {
			let i = 0;
			return {
				getReader: () => ({
					read: async () => {
						if (i < chunks.length) {
							return { done: false, value: chunks[i++] };
						}
						return { done: true, value: undefined };
					},
				}),
			};
		},
	};
}

describe("splitCSVLine", () => {
	it("splits single char delimiter", () => {
		assert.deepEqual(splitCSVLine("a,b,c", ","), ["a", "b", "c"]);
	});

	it("handles quotes with single char delimiter", () => {
		assert.deepEqual(splitCSVLine('a,"b,c",d', ","), ["a", '"b,c"', "d"]);
		assert.deepEqual(splitCSVLine('"a,b",c', ","), ['"a,b"', "c"]);
		assert.deepEqual(splitCSVLine('a,"b,c"', ","), ["a", '"b,c"']);
	});

	it("splits multi char delimiter", () => {
		assert.deepEqual(splitCSVLine("a||b||c", "||"), ["a", "b", "c"]);
		assert.deepEqual(splitCSVLine("a||||c", "||"), ["a", "", "c"]);
	});
});

describe("parseCSV", () => {
	it("parses simple CSV", async () => {
		const file = createMockFile("A,B\n1,2\n3,4");
		const result = await parseCSV(file);

		assert.deepEqual(result.columns, ["A", "B"]);
		assert.equal(result.rowCount, 2);
		assert.equal(result.data.length, 2);
		assert.equal(result.data[0][0], 1);
		assert.equal(result.data[0][1], 3);
		assert.equal(result.data[1][0], 2);
		assert.equal(result.data[1][1], 4);
	});

	it("handles empty file error", async () => {
		const file = createMockFile("");
		await assert.rejects(parseCSV(file), /Empty CSV file/);
	});

	it("respects startRow", async () => {
		const file = createMockFile("skip\nskip2\nA,B\n1,2");
		const result = await parseCSV(file, { startRow: 3 });

		assert.deepEqual(result.columns, ["A", "B"]);
		assert.equal(result.rowCount, 1);
		assert.equal(result.data[0][0], 1);
	});

	it("respects commentChar", async () => {
		const file = createMockFile("# comment\nA,B\n# another comment\n1,2");
		const result = await parseCSV(file, { commentChar: "#" });

		assert.deepEqual(result.columns, ["A", "B"]);
		assert.equal(result.rowCount, 1);
		assert.equal(result.data[0][0], 1);
	});

	it("strips BOM", async () => {
		const encoder = new TextEncoder();
		const bomChunk = new Uint8Array([0xef, 0xbb, 0xbf]);
		const restChunk = encoder.encode("A,B\n1,2");

		const bomFile = {
			stream: () => {
				let i = 0;
				return {
					getReader: () => ({
						read: async () => {
							if (i === 0) {
								i++;
								return { done: false, value: bomChunk };
							}
							if (i === 1) {
								i++;
								return { done: false, value: restChunk };
							}
							return { done: true, value: undefined };
						},
					}),
				};
			},
		};

		const result = await parseCSV(bomFile);
		assert.deepEqual(result.columns, ["A", "B"]);
		assert.equal(result.data[0][0], 1);
	});

	it("handles multi-character delimiter fallback", async () => {
		const file = createMockFile("A||B\n1||2\n3||4");
		const result = await parseCSV(file, { delimiter: "||" });

		assert.deepEqual(result.columns, ["A", "B"]);
		assert.equal(result.rowCount, 2);
		assert.equal(result.data.length, 2);
		assert.equal(result.data[0][0], 1);
		assert.equal(result.data[1][1], 4);
	});

	it("handles empty lines", async () => {
		const file = createMockFile("A,B\n\n1,2\n\n3,4\n");
		const result = await parseCSV(file);

		assert.equal(result.rowCount, 2);
		assert.equal(result.data[0][0], 1);
		assert.equal(result.data[0][1], 3);
	});

	it("handles quotes around fields in row", async () => {
		const file = createMockFile('A,B\n"1","2"');
		const result = await parseCSV(file);

		assert.equal(result.rowCount, 1);
		assert.equal(result.data[0][0], 1);
		assert.equal(result.data[1][0], 2);
	});

	it("handles column configs filtering", async () => {
		const file = createMockFile("A,B,C\n1,2,3");
		const configs = [
			{ index: 0, name: "A", type: "number" },
			{ index: 1, name: "B", type: "ignore" },
			{ index: 2, name: "NewC", type: "number" },
		];

		const result = await parseCSV(file, { columnConfigs: configs });

		assert.deepEqual(result.columns, ["A", "NewC"]);
		assert.equal(result.data.length, 2);
		assert.equal(result.data[0][0], 1);
		assert.equal(result.data[1][0], 3);
	});

	it("handles european decimal point", async () => {
		const file = createMockFile("A;B\n1,2;3,4");
		const result = await parseCSV(file, { delimiter: ";", decimalPoint: "," });

		assert.equal(result.data[0][0], 1.2);
		assert.equal(result.data[1][0], 3.4);
	});

	it("handles quotes with multi-character delimiters", async () => {
		const file = createMockFile('A||B\n"1"||"2"');
		const result = await parseCSV(file, { delimiter: "||" });

		assert.equal(result.rowCount, 1);
		assert.equal(result.data[0][0], 1);
		assert.equal(result.data[1][0], 2);
	});

	it("handles capacity expansion", async () => {
		const lines = ["A,B"];
		for (let i = 0; i < 2000; i++) {
			lines.push(`${i},${i}`);
		}
		const file = createMockFile(lines.join("\n"));
		const result = await parseCSV(file);

		assert.equal(result.rowCount, 2000);
		assert.equal(result.data[0][0], 0);
		assert.equal(result.data[0][1999], 1999);
	});
});

describe("parseCSV on real-world files", () => {
	const bytesFile = (...chunks) => ({
		stream: () =>
			new ReadableStream({
				start(c) {
					for (const chunk of chunks) c.enqueue(chunk);
					c.close();
				},
			}),
	});
	const column = (data) => Array.from(data);

	it("keeps an empty first cell of a tab-separated row", async () => {
		const file = createMockFile("a\tb\tc\n1\t2\t3\n\t5\t6");
		const { data } = await parseCSV(file, { delimiter: "\t" });
		assert.deepEqual(data.map(column), [
			[1, NaN],
			[2, 5],
			[3, 6],
		]);
	});

	it("counts the header row like the preview, without blank lines", async () => {
		const file = createMockFile("meta\n\n# note\nt,v\n1,10");
		const result = await parseCSV(file, { startRow: 2, commentChar: "#" });
		assert.deepEqual(result.columns, ["t", "v"]);
		assert.deepEqual(column(result.data[1]), [10]);
	});

	it("rejects a header row past the end of the file", async () => {
		await assert.rejects(
			parseCSV(createMockFile("a,b\n1,2"), { startRow: 9 }),
			/no row 9/,
		);
	});

	it("reads a quoted cell that spans lines and chunks", async () => {
		const file = createMockFile('t,"Temp\n(C)",v\n1,"x\ny",3\n4,z,6');
		const result = await parseCSV(file);
		assert.deepEqual(result.columns, ["t", "Temp (C)", "v"]);
		assert.deepEqual(column(result.data[2]), [3, 6]);
	});

	it("a stray quote does not swallow the following rows", async () => {
		const file = createMockFile('size,v\n5" pipe,1\n"open,2\n7,3');
		const result = await parseCSV(file);
		assert.deepEqual(column(result.data[1]), [1, 2, 3]);
	});

	it("decodes Windows-1252, even when it only shows up late", async () => {
		const latin1 = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));
		const result = await parseCSV(
			bytesFile(latin1("t,v\n1,ok\n"), latin1("2,20 \u00b0C\n3,\u00e4")),
			{ columnConfigs: [{ index: 1, type: "categorical" }] },
		);
		assert.deepEqual([...result.categoricalMaps[1].keys()], ["ok", "20 °C", "ä"]);
	});

	it("decodes UTF-16 by its byte order mark", async () => {
		const text = "\ufefft;°C\n1;2";
		const bytes = new Uint8Array(text.length * 2);
		const view = new DataView(bytes.buffer);
		for (let i = 0; i < text.length; i++) {
			view.setUint16(i * 2, text.charCodeAt(i), true);
		}
		const result = await parseCSV(bytesFile(bytes), { delimiter: ";" });
		assert.deepEqual(result.columns, ["t", "°C"]);
		assert.deepEqual(column(result.data[1]), [2]);
	});
});

describe("joinQuotedLines", () => {
	it("hands back an open record until more lines arrive", () => {
		assert.deepEqual(joinQuotedLines(["1,2", '3,"a'], ",", false), {
			records: ["1,2"],
			rest: ['3,"a'],
		});
	});

	it("gives up on a quote that never closes", () => {
		const lines = ['"open', ...Array.from({ length: 200 }, () => "x")];
		assert.deepEqual(joinQuotedLines(lines, ",", false).records, lines);
	});
});

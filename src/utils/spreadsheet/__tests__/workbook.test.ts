import { describe, expect, it } from "vitest";
import { openWorkbook } from "../workbook.js";
import { ods, xlsx, type XlsxParts, zip } from "./fixtures";

async function csvOf(bytes: Uint8Array<ArrayBuffer>, index = 0) {
	const rows = await (await openWorkbook(bytes)).read(index);
	return rows.toCsv(500).csv;
}

const xlsxCsv = async (rows: string, parts?: Partial<XlsxParts>) =>
	csvOf(await xlsx({ sheets: { S: rows }, ...parts }));

describe("xlsx", () => {
	it("reads shared strings, rich text and escapes", async () => {
		const strings = [
			"<si><t>plain</t></si>",
			'<si><t xml:space="preserve"> kept </t></si>',
			"<si><r><rPr><b/></rPr><t>ri</t></r><r><t>ch</t></r></si>",
			"<si><t>a &amp; b &lt;c&gt; &#228;&#x1F600;</t></si>",
			'<si><t>x, "y"\nz</t></si>',
			"<si><t>漢字</t><rPh><t>かんじ</t></rPh></si>",
			"<si><t>a_x000D_\nb_x005F_</t></si>",
			"<si><t><![CDATA[<raw> &amp;]]> t</t></si>",
			"<si><t/></si>",
		];
		const cells = strings.map((_, i) => `<c t="s"><v>${i}</v></c>`).join("");
		expect(
			await xlsxCsv(`<row>${cells}<c><v>1</v></c></row>`, {
				strings: strings.join(""),
			}),
		).toBe(
			'plain, kept ,rich,a & b <c> ä😀,"x, ""y""\nz",漢字,"a\nb_",<raw> &amp; t,,1',
		);
	});

	it("reads every cell type and cached formula results", async () => {
		const cells = [
			'<c t="inlineStr"><is><t>in</t></is></c>',
			'<c t="inlineStr"><is><r><t>r1</t></r><r><t>,r2</t></r></is></c>',
			'<c t="b"><v>1</v></c><c t="b"><v>0</v></c>',
			'<c t="e"><v>#DIV/0!</v></c>',
			'<c t="str"><f>A1&amp;"x"</f><v>res</v></c>',
			"<c><f>1+1</f><v>2</v></c>",
			"<c><f>1+1</f></c>",
			'<c t="d"><v>2024-03-05T12:30:00</v></c>',
		];
		expect(await xlsxCsv(`<row>${cells.join("")}</row>`)).toBe(
			'in,"r1,r2",TRUE,FALSE,#DIV/0!,res,2,,2024-03-05 12:30:00',
		);
	});

	it("writes numbers at the shortest full precision", async () => {
		expect(
			await xlsxCsv(
				"<row><c><v>0.10000000000000001</v></c><c><v>1.50</v></c><c><v>1E-3</v></c></row>",
			),
		).toBe("0.1,1.5,0.001");
	});

	it("places cells by reference, or in order without one", async () => {
		expect(
			await xlsxCsv(
				'<row r="2"><c r="B2"><v>1</v></c><c r="AA2"><v>2</v></c></row><row r="4"><c r="C4"><v>3</v></c><c><v>4</v></c></row>',
			),
		).toBe(`1${",".repeat(25)}2\n${",".repeat(25)}\n,3,4${",".repeat(23)}`);
		expect(
			await xlsxCsv(
				"<row><c><v>1</v></c><c><v>2</v></c></row><row/><row><c/><c><v>3</v></c></row>",
			),
		).toBe("1,2\n,\n,3");
	});

	it("starts at the stated dimension and drops blank cells at the end", async () => {
		const rows = '<row r="2"><c r="B2"><v>1</v></c><c r="C2" s="0"/></row>';
		expect(await xlsxCsv(rows, { dimension: "A1:D9" })).toBe(",\n,1");
		// Streaming writers state "A1" for any sheet.
		expect(await xlsxCsv(rows, { dimension: "A1" })).toBe("1");
	});

	it("lists sheets in workbook order and resolves their files", async () => {
		const book = await openWorkbook(
			await xlsx({
				sheets: { "Z & Co": "<row><c><v>1</v></c></row>", A: "" },
			}),
		);
		expect(book.names).toEqual(["Z & Co", "A"]);
		expect((await book.read(0)).toCsv(9)).toEqual({ csv: "1", headEnd: 1 });
		expect((await book.read(1)).toCsv(9)).toEqual({ csv: "", headEnd: 0 });
	});

	it("reads files with namespace prefixes and other paths", async () => {
		const bytes = await zip({
			"[Content_Types].xml": "<Types/>",
			"_rels/.rels":
				'<p:Relationships><p:Relationship Type="x/officeDocument" Target="/Book/wb.xml"/></p:Relationships>',
			"Book/wb.xml":
				"<x:workbook><x:sheets><x:sheet name='S' q:id='a'/></x:sheets></x:workbook>",
			"Book/_rels/wb.xml.rels":
				'<Relationships><Relationship Id="a" Type="x/worksheet" Target="../Sheets/my%20sheet.xml"/></Relationships>',
			"Sheets\\My Sheet.xml":
				"<x:worksheet><x:sheetData><x:row><x:c><x:v>5</x:v></x:c></x:row></x:sheetData></x:worksheet>",
		});
		expect(await csvOf(bytes)).toBe("5");
	});

	it("says which sheet has no file", async () => {
		const bytes = await zip({
			"[Content_Types].xml": "<Types/>",
			"xl/workbook.xml": '<workbook><sheet name="S" r:id="a"/></workbook>',
		});
		await expect(csvOf(bytes)).rejects.toThrow(/"S" is missing/);
	});

	it("writes dates by cell style, in both date systems", async () => {
		const row =
			'<row><c s="1"><v>43894.25</v></c><c s="2"><v>43894.25</v></c><c s="3"><v>43894.25</v></c><c s="9"><v>43894.25</v></c></row>';
		const formats = [14, "hh:mm", '0.0 "days"'];
		expect(await xlsxCsv(row, { formats })).toBe(
			"2020-03-04 06:00:00,06:00,43894.25,43894.25",
		);
		expect(await xlsxCsv(row, { formats, date1904: true })).toBe(
			"2024-03-05 06:00:00,06:00,43894.25,43894.25",
		);
	});

	it("reads a sheet that arrives in many pieces", async () => {
		const count = 20_000;
		const rows = Array.from(
			{ length: count },
			(_, i) => `<row r="${i + 1}"><c r="A${i + 1}"><v>${i}</v></c></row>`,
		);
		const csv = await xlsxCsv(rows.join(""));
		expect(csv).toBe(Array.from({ length: count }, (_, i) => i).join("\n"));
	});
});

const cell = (attrs: string, content = "") =>
	`<table:table-cell ${attrs}>${content}</table:table-cell>`;
const float = (v: number, attrs = "") =>
	cell(`office:value-type="float" office:value="${v}" ${attrs}`);
const text = (content: string) => cell('office:value-type="string"', content);
const row = (content: string, attrs = "") =>
	`<table:table-row ${attrs}>${content}</table:table-row>`;
const odsCsv = async (rows: string) => csvOf(await ods({ S: rows }));

describe("ods", () => {
	it("reads every value type", async () => {
		const cells = [
			float(1.5),
			cell('office:value-type="percentage" office:value="0.125"'),
			cell(
				'office:value-type="currency" office:value="3"',
				"<text:p>3 €</text:p>",
			),
			cell('office:value-type="boolean" office:boolean-value="true"'),
			cell('office:value-type="boolean" office:boolean-value="false"'),
			cell('office:value-type="date" office:date-value="2024-03-05"'),
			cell('office:value-type="date" office:date-value="2024-03-05T12:30:14.4"'),
			cell('office:value-type="time" office:time-value="PT36H30M05S"'),
			cell('office:value-type="time" office:time-value="-PT0H30M"'),
			cell('office:value-type="time" office:time-value="soon"'),
			cell(
				'office:value-type="string" office:string-value="" calcext:value-type="error"',
				"<text:p>#DIV/0!</text:p>",
			),
		];
		expect(await odsCsv(row(cells.join("")))).toBe(
			"1.5,0.125,3,TRUE,FALSE,2024-03-05,2024-03-05 12:30:14.400,36:30:05,-00:30:00,soon,#DIV/0!",
		);
	});

	it("reads the text of a cell without its comments and drawings", async () => {
		const cells = [
			text("<text:p>two</text:p><text:p/><text:p>lines</text:p>"),
			text(
				'<text:p>a<text:s text:c="2"/>b<text:s/>c<text:tab/>d<text:line-break/>\n e <text:span>f</text:span></text:p>',
			),
			text(
				"<office:annotation><dc:date>2024</dc:date><text:p>note</text:p></office:annotation><text:p>cell &amp; co</text:p><draw:frame><draw:text-box><text:p>box</text:p></draw:text-box></draw:frame>",
			),
			cell('office:value-type="string" office:string-value="given"'),
		];
		expect(await odsCsv(row(cells.join("")))).toBe(
			'"two\n\nlines","a  b c\td\n e f",cell & co,given',
		);
	});

	it("expands repeated cells and rows, but not the blank rest", async () => {
		expect(
			await odsCsv(
				row(float(1, 'table:number-columns-repeated="3"')) +
					row(
						'<table:table-cell table:number-columns-repeated="16384"/>',
						'table:number-rows-repeated="2"',
					) +
					row(
						`<table:table-cell/>${float(5)}<table:table-cell table:number-columns-repeated="16382"/>`,
						'table:number-rows-repeated="2"',
					) +
					row(
						'<table:table-cell table:number-columns-repeated="16384"/>',
						'table:number-rows-repeated="1048570"',
					),
			),
		).toBe("1,1,1\n,,\n,,\n,5,\n,5,");
	});

	it("leaves the covered part of merged cells blank", async () => {
		const covered = `<table:covered-table-cell office:value-type="float" office:value="9"/>`;
		expect(await odsCsv(row(float(1) + covered + float(2)))).toBe("1,,2");
	});

	it("lists the sheets", async () => {
		const book = await openWorkbook(
			await ods({ One: row(float(1)), Two: row(float(2)) }),
		);
		expect(book.names).toEqual(["One", "Two"]);
		expect((await book.read(1)).toCsv(9).csv).toBe("2");
	});
});

describe("files it cannot read", () => {
	const utf16 = (s: string) =>
		Uint8Array.from([...s].flatMap((c) => [c.charCodeAt(0), 0]));
	const ole = (name: string) =>
		new Uint8Array([
			...[0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1],
			...utf16(name),
		]);
	const good = () =>
		xlsx({ sheets: { S: "<row><c><v>123456789</v></c></row>" } });

	it("asks to save an .xls file as .xlsx", async () => {
		await expect(openWorkbook(ole("Workbook"))).rejects.toThrow(
			/\.xls format is not supported.*as \.xlsx/,
		);
	});

	it("names a password as the reason", async () => {
		const files = [
			ole("EncryptedPackage"),
			await xlsx({ sheets: { S: "" } }, { flags: 1 }),
			await ods({}, { "META-INF/manifest.xml": "<manifest:encryption-data/>" }),
		];
		for (const file of files) {
			await expect(openWorkbook(file)).rejects.toThrow(/password-protected/);
		}
	});

	it("asks to save an .xlsb file as .xlsx", async () => {
		const bytes = await xlsx({
			sheets: {},
			files: {
				"_rels/.rels":
					'<Relationships><Relationship Type="x/officeDocument" Target="xl/workbook.bin"/></Relationships>',
			},
		});
		await expect(openWorkbook(bytes)).rejects.toThrow(/\.xlsb/);
	});

	it("rejects text files and other archives", async () => {
		const files = [
			new TextEncoder().encode("<html><table>"),
			await zip({ "word/document.xml": "" }),
			new Uint8Array(),
		];
		for (const file of files) {
			await expect(openWorkbook(file)).rejects.toThrow(/not an \.xlsx or \.ods/);
		}
	});

	it("reports a truncated archive as damaged", async () => {
		const bytes = await good();
		await expect(openWorkbook(bytes.slice(0, bytes.length - 60))).rejects.toThrow(
			/damaged/,
		);
	});

	it("reports broken contents as damaged", async () => {
		const bytes = await good();
		const damage = (from: number, value: number, length = 1) => {
			const copy = bytes.slice();
			copy.fill(value, from, from + length);
			return copy;
		};
		const end = bytes.length - 22;
		const directory = new DataView(bytes.buffer).getUint32(end + 16, true);
		const cases = [
			damage(end + 16, 0xff, 4), // offset of the directory
			damage(directory, 0), // its first entry
			damage(directory + 10, 99), // method
			damage(directory + 24, 0xff), // size
			damage(30 + "[Content_Types].xml".length, 0xff, directory - 50),
		];
		// The first entry is [Content_Types].xml, which is never unpacked.
		const rels = directory + 46 + "[Content_Types].xml".length;
		cases[2] = damage(rels + 10, 99);
		cases[3] = damage(rels + 24, 0xff);
		cases.push(damage(rels + 42, 7)); // offset of the entry
		for (const file of cases) {
			await expect(csvOf(file)).rejects.toThrow(/damaged/);
		}
	});

	it("refuses a sheet whose cells are absurdly far apart", async () => {
		const rows =
			'<row r="1"><c r="A1"><v>1</v></c></row><row r="1000000"><c r="XFD1000000"><v>1</v></c></row>';
		await expect(xlsxCsv(rows)).rejects.toThrow(/too large/);
	});
});

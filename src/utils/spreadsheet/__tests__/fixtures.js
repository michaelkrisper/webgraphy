const encoder = new TextEncoder();

async function deflate(data) {
	const stream = new Response(data).body;
	const packed = stream.pipeThrough(new CompressionStream("deflate-raw"));
	return new Uint8Array(await new Response(packed).arrayBuffer());
}

/** With `zip64`, sizes and offsets are in the 64-bit fields. */
export async function zip(
	files,
	{ stored = false, flags = 0, zip64 = false } = {},
) {
	const parts = [];
	const directory = [];
	const names = Object.keys(files);
	let offset = 0;
	for (const path of names) {
		const name = encoder.encode(path);
		const data = encoder.encode(files[path]);
		const packed = stored ? data : await deflate(data);
		// The CRC stays 0: the reader checks sizes only.
		const local = new DataView(new ArrayBuffer(30));
		local.setUint32(0, 0x04034b50, true);
		local.setUint16(6, flags, true);
		local.setUint16(8, stored ? 0 : 8, true);
		local.setUint32(18, packed.length, true);
		local.setUint32(22, data.length, true);
		local.setUint16(26, name.length, true);
		const entry = new Uint8Array(46);
		entry.set(new Uint8Array(local.buffer).subarray(4), 6);
		const view = new DataView(entry.buffer);
		view.setUint32(0, 0x02014b50, true);
		view.setUint32(42, offset, true);
		// Some other field comes first.
		const extra = new DataView(new ArrayBuffer(zip64 ? 34 : 0));
		if (zip64) {
			extra.setUint16(0, 0x5455, true);
			extra.setUint16(2, 2, true);
			extra.setUint16(6, 1, true);
			extra.setUint16(8, 24, true);
			[data.length, packed.length, offset].forEach((n, i) => {
				extra.setBigUint64(10 + i * 8, BigInt(n), true);
				view.setUint32([24, 20, 42][i], 0xffffffff, true);
			});
			view.setUint16(30, extra.byteLength, true);
		}
		parts.push(new Uint8Array(local.buffer), name, packed);
		directory.push(entry, name, new Uint8Array(extra.buffer));
		offset += 30 + name.length + packed.length;
	}
	const end = new DataView(new ArrayBuffer(22));
	end.setUint32(0, 0x06054b50, true);
	end.setUint16(8, names.length, true);
	end.setUint16(10, zip64 ? 0xffff : names.length, true);
	const directorySize = directory.reduce((n, d) => n + d.length, 0);
	end.setUint32(12, directorySize, true);
	end.setUint32(16, zip64 ? 0xffffffff : offset, true);
	// The 64-bit end of the directory, and a pointer to it.
	const end64 = new DataView(new ArrayBuffer(zip64 ? 56 + 20 : 0));
	if (zip64) {
		end64.setUint32(0, 0x06064b50, true);
		end64.setBigUint64(32, BigInt(names.length), true);
		end64.setBigUint64(48, BigInt(offset), true);
		end64.setUint32(56, 0x07064b50, true);
		end64.setBigUint64(64, BigInt(offset + directorySize), true);
	}

	const ends = [end64, end].map((view) => new Uint8Array(view.buffer));
	const all = [...parts, ...directory, ...ends];
	const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
	let at = 0;
	for (const part of all) {
		out.set(part, at);
		at += part.length;
	}
	return out;
}

const escapeXml = (text) =>
	text
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll('"', "&quot;");

const RELATIONS =
	"http://schemas.openxmlformats.org/officeDocument/2006/relationships";

export function xlsx(
	{ sheets, strings, formats = [], date1904, dimension, files },
	options,
) {
	const names = Object.keys(sheets);
	const id = (f, i) => (typeof f === "number" ? f : 164 + i);
	const relation = (rel, type, target) =>
		`<Relationship Id="${rel}" Type="${RELATIONS}/${type}" Target="${target}"/>`;
	const parts = {
		"[Content_Types].xml": "<Types/>",
		"_rels/.rels": `<Relationships>${relation("r", "officeDocument", "xl/workbook.xml")}</Relationships>`,
		"xl/workbook.xml": `<?xml version="1.0"?>
<workbook xmlns:r="${RELATIONS}"><workbookPr date1904="${date1904 ? 1 : 0}"/><sheets>${names
			.map(
				(n, i) => `<sheet name="${escapeXml(n)}" sheetId="${i + 9}" r:id="s${i}"/>`,
			)
			.join("")}</sheets></workbook>`,
		"xl/_rels/workbook.xml.rels": `<Relationships>${names
			.map((_, i) => relation(`s${i}`, "worksheet", `worksheets/s${i}.xml`))
			.join(
				"",
			)}${relation("st", "styles", "/xl/styles.xml")}${relation("ss", "sharedStrings", "sharedStrings.xml")}</Relationships>`,
		"xl/styles.xml": `<styleSheet><numFmts>${formats
			.map((f, i) =>
				typeof f === "string"
					? `<numFmt numFmtId="${id(f, i)}" formatCode="${escapeXml(f)}"/>`
					: "",
			)
			.join(
				"",
			)}</numFmts><cellStyleXfs><xf numFmtId="14"/></cellStyleXfs><cellXfs><xf numFmtId="0"/>${formats
			.map((f, i) => `<xf numFmtId="${id(f, i)}"><alignment/></xf>`)
			.join("")}</cellXfs></styleSheet>`,
	};
	if (strings) parts["xl/sharedStrings.xml"] = `<sst>${strings}</sst>`;
	names.forEach((n, i) => {
		parts[`xl/worksheets/s${i}.xml`] =
			`<worksheet>${dimension ? `<dimension ref="${dimension}"/>` : ""}<sheetData>${sheets[n]}</sheetData></worksheet>`;
	});
	return zip({ ...parts, ...files }, options);
}

/** `<row>` elements for rows of numbers and text. */
export const sheetRows = (rows) =>
	rows
		.map(
			(row, r) =>
				`<row r="${r + 1}">${row
					.map((v) =>
						typeof v === "number"
							? `<c><v>${v}</v></c>`
							: `<c t="inlineStr"><is><t>${escapeXml(v)}</t></is></c>`,
					)
					.join("")}</row>`,
		)
		.join("");

/** `tables` are `<table:table-row>` elements of each sheet, by name. */
export const ods = (tables, files) =>
	zip({
		mimetype: "application/vnd.oasis.opendocument.spreadsheet",
		"content.xml": `<?xml version="1.0"?><office:document-content><office:body><office:spreadsheet>${Object.entries(
			tables,
		)
			.map(
				([name, rows]) =>
					`<table:table table:name="${escapeXml(name)}"><table:table-column/>${rows}</table:table>`,
			)
			.join("")}</office:spreadsheet></office:body></office:document-content>`,
		...files,
	});

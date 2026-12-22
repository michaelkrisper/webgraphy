import { describe, expect, it } from "vitest";
import { XmlReader } from "../xml.js";

/** Every tag as "text|name", with "/" where it opens or closes. */
function read(pieces: string[]) {
	const xml = new XmlReader();
	const out: string[] = [];
	for (const piece of pieces) {
		xml.feed(piece);
		while (xml.next()) {
			const attr = xml.attr("a");
			out.push(
				`${xml.text()}|${xml.opens ? "" : "/"}${xml.name}${xml.opens && xml.closes ? "/" : ""}${attr === undefined ? "" : `=${attr}`}`,
			);
		}
	}
	return out;
}

const DOC = `<?xml version="1.0"?><!DOCTYPE r><!-- <no> --><r a='1 > "0"'>x &lt;<!-- c -->y<![CDATA[<&amp;]]>z<n:e  b = "2"	n:a = "&quot;&#65;"/>
<f ba="3" a=""></f ></r>`;
const TAGS = [
	"|?xml",
	'|r=1 > "0"',
	'x <y<&amp;z|e/="A',
	"\n|f=",
	"|/f",
	"|/r",
];

describe("XmlReader", () => {
	it("reads tags, attributes and text", () => {
		expect(read([DOC])).toEqual(TAGS);
	});

	it("reads the same wherever the text is split", () => {
		for (let i = 1; i < DOC.length; i++) {
			expect(read([DOC.slice(0, i), DOC.slice(i)])).toEqual(TAGS);
		}
		expect(read([...DOC])).toEqual(TAGS);
	});

	it("keeps unknown entities and survives broken attributes", () => {
		expect(read(["&nope;&#x110000;<e a>", "<e a=>", '<e b="1" a=1>'])).toEqual([
			"&nope;&#x110000;|e",
			"|e",
			"|e",
		]);
	});
});

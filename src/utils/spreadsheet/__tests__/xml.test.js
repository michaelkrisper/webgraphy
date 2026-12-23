import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { XmlReader } from "../xml.js";

/** Every tag as "text|name", with "/" where it opens or closes. */
function read(pieces) {
	const xml = new XmlReader();
	const out = [];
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
		assert.deepEqual(read([DOC]), TAGS);
	});

	it("reads the same wherever the text is split", () => {
		for (let i = 1; i < DOC.length; i++) {
			assert.deepEqual(read([DOC.slice(0, i), DOC.slice(i)]), TAGS);
		}
		assert.deepEqual(read([...DOC]), TAGS);
	});

	it("keeps unknown entities and survives broken attributes", () => {
		assert.deepEqual(read(["&nope;&#x110000;<e a>", "<e a=>", '<e b="1" a=1>']), [
			"&nope;&#x110000;|e",
			"|e",
			"|e",
		]);
	});
});

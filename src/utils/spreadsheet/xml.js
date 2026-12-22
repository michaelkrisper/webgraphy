const ENTITIES = new Map([
	["lt", "<"],
	["gt", ">"],
	["amp", "&"],
	["quot", '"'],
	["apos", "'"],
]);

/** @param {string} text */
function decode(text) {
	if (!text.includes("&")) return text;
	return text.replace(
		/&(?:#x([\da-f]{1,6})|#(\d{1,7})|(\w+));/gi,
		(all, hex, dec, name) => {
			if (name) return ENTITIES.get(name) ?? all;
			const code = hex ? Number.parseInt(hex, 16) : Number(dec);
			return code <= 0x10ffff ? String.fromCodePoint(code) : all;
		},
	);
}

const SPACE = 32;
const QUOTE = 34;
const APOSTROPHE = 39;
const SLASH = 47;
const COLON = 58;
const EQUALS = 61;
const TAG_END = 62;

/**
 * Reads XML tag by tag from text that arrives in pieces (workers have no
 * DOMParser, and a sheet can be larger than the longest string).
 *
 *     xml.feed(piece);
 *     while (xml.next()) switch (xml.name) { ... }
 */
export class XmlReader {
	/** Name of the current tag without its namespace prefix. */
	name = "";
	/** The tag starts an element: `<c>` or `<c/>`. */
	opens = false;
	/** The tag ends an element: `</c>` or `<c/>`. */
	closes = false;

	#buffer = "";
	/** End of the last tag read, where the next text starts. */
	#pos = 0;
	/** Text before the last comment or CDATA section, for the next tag. */
	#lead = "";
	/** The same for the current tag; the rest is `#textFrom` to `#textTo`. */
	#textStart = "";
	#textFrom = 0;
	#textTo = 0;
	#attrsFrom = 0;
	#attrsTo = 0;

	/** @param {string} piece */
	feed(piece) {
		this.#buffer = this.#buffer.slice(this.#pos) + piece;
		this.#pos = 0;
	}

	/** Moves to the next tag; false when it needs another piece. */
	next() {
		const buffer = this.#buffer;
		for (;;) {
			const start = buffer.indexOf("<", this.#pos);
			if (start < 0) return false;
			if (buffer[start + 1] === "!") {
				if (!this.#skipMarkup(start)) return false;
				continue;
			}
			const closing = buffer.charCodeAt(start + 1) === SLASH;
			let nameFrom = start + (closing ? 2 : 1);
			let nameTo = 0;
			let i = nameFrom;
			for (; ; i++) {
				const c = buffer.charCodeAt(i);
				if (Number.isNaN(c)) return false;
				if (c === TAG_END) break;
				if (nameTo === 0) {
					if (c === COLON) nameFrom = i + 1;
					else if (c <= SPACE || c === SLASH) nameTo = i;
				} else if (c === QUOTE || c === APOSTROPHE) {
					i = buffer.indexOf(c === QUOTE ? '"' : "'", i + 1);
					if (i < 0) return false;
				}
			}
			this.name = buffer.slice(nameFrom, nameTo || i);
			this.opens = !closing;
			this.closes = closing || buffer.charCodeAt(i - 1) === SLASH;
			this.#textStart = this.#lead;
			this.#lead = "";
			this.#textFrom = this.#pos;
			this.#textTo = start;
			this.#attrsFrom = nameTo || i;
			this.#attrsTo = i;
			this.#pos = i + 1;
			return true;
		}
	}

	/**
	 * Steps over a comment, CDATA section or doctype, keeping the text.
	 * @param {number} start
	 */
	#skipMarkup(start) {
		const buffer = this.#buffer;
		if (buffer.length < start + 9) return false;
		const cdata = buffer.startsWith("<![CDATA[", start);
		const close = cdata ? "]]>" : buffer.startsWith("<!--", start) ? "-->" : ">";
		const end = buffer.indexOf(close, start + (cdata ? 9 : 4));
		if (end < 0) return false;
		this.#lead += decode(buffer.slice(this.#pos, start));
		if (cdata) this.#lead += buffer.slice(start + 9, end);
		this.#pos = end + close.length;
		return true;
	}

	/** The text between the previous tag and this one. */
	text() {
		const text = decode(this.#buffer.slice(this.#textFrom, this.#textTo));
		return this.#textStart === "" ? text : this.#textStart + text;
	}

	/**
	 * An attribute of the current tag. Without a prefix, `name` matches the
	 * attribute under any prefix.
	 * @param {string} name
	 * @returns {string | undefined}
	 */
	attr(name) {
		const buffer = this.#buffer;
		const to = this.#attrsTo;
		let i = this.#attrsFrom;
		while (i < to) {
			while (i < to && buffer.charCodeAt(i) <= SPACE) i++;
			const nameFrom = i;
			while (i < to && buffer.charCodeAt(i) !== EQUALS) i++;
			let nameTo = i;
			while (buffer.charCodeAt(nameTo - 1) <= SPACE) nameTo--;
			i++;
			while (i < to && buffer.charCodeAt(i) <= SPACE) i++;
			const valueTo = buffer.indexOf(buffer[i], i + 1);
			if (i >= to || valueTo < 0) return undefined;
			const at = nameTo - name.length;
			if (
				(at === nameFrom ||
					(at > nameFrom && buffer.charCodeAt(at - 1) === COLON)) &&
				buffer.startsWith(name, at)
			) {
				return decode(buffer.slice(i + 1, valueTo));
			}
			i = valueTo + 1;
		}
		return undefined;
	}
}

/** Files carry no encoding label: Excel still saves "CSV" as Windows-1252. */

const LF = 10;

/**
 * @param {Uint8Array} a
 * @param {Uint8Array} b
 * @returns {Uint8Array}
 */
function concat(a, b) {
	if (a.length === 0) return b;
	if (b.length === 0) return a;
	const out = new Uint8Array(a.length + b.length);
	out.set(a);
	out.set(b, a.length);
	return out;
}

/**
 * Decodes a text file chunk by chunk as UTF-8, UTF-16 (by its BOM) or, once a
 * line is not valid UTF-8, Windows-1252. Single-byte text is decided on whole
 * lines, so a character split between two chunks is never misjudged; the
 * unfinished last line is held back until the next call or `done`.
 * @returns {(chunk: Uint8Array | undefined, done: boolean) => string}
 */
export function createLineDecoder() {
	/** @type {Uint8Array} */
	let pending = new Uint8Array(0);
	/** @type {TextDecoder | null} */
	let utf16 = null;
	let sniffed = false;
	let singleByte = false;
	let sawMultiByte = false;

	/**
	 * @param {Uint8Array} bytes
	 * @returns {string}
	 */
	const decodeLines = (bytes) => {
		if (singleByte) return new TextDecoder("windows-1252").decode(bytes);
		try {
			const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
			sawMultiByte ||= text.length !== bytes.length;
			return text;
		} catch {
			// Valid multi-byte text before this makes it UTF-8 with a broken byte.
			singleByte = !sawMultiByte;
			return new TextDecoder(singleByte ? "windows-1252" : "utf-8").decode(bytes);
		}
	};

	return (chunk, done) => {
		let bytes = concat(pending, chunk ?? new Uint8Array(0));
		pending = new Uint8Array(0);
		if (!sniffed) {
			if (bytes.length < 2 && !done) {
				pending = bytes;
				return "";
			}
			sniffed = true;
			if (bytes[0] === 0xff && bytes[1] === 0xfe) {
				utf16 = new TextDecoder("utf-16le");
			} else if (bytes[0] === 0xfe && bytes[1] === 0xff) {
				utf16 = new TextDecoder("utf-16be");
			}
		}
		if (utf16) return utf16.decode(bytes, { stream: !done });
		if (!done) {
			const cut = bytes.lastIndexOf(LF) + 1;
			pending = bytes.slice(cut);
			bytes = bytes.subarray(0, cut);
		}
		return decodeLines(bytes);
	};
}

/** @typedef {Map<string, { method: number, size: number, data: () => Uint8Array }>} Zip */

const END_OF_DIRECTORY = 0x06054b50;
const DIRECTORY_ENTRY = 0x02014b50;
const LOCAL_ENTRY = 0x04034b50;
const MAX_COMMENT = 0xffff;

export const damaged = () =>
	new Error("The file is damaged: its contents cannot be unpacked.");

/** @param {string} path */
const keyOf = (path) =>
	path.replaceAll("\\", "/").replace(/^\/+/, "").toLowerCase();

/** @param {DataView} view */
function findEndOfDirectory(view) {
	const last = view.byteLength - 22;
	for (let i = last; i >= 0 && i >= last - MAX_COMMENT; i--) {
		if (view.getUint32(i, true) === END_OF_DIRECTORY) return i;
	}
	throw damaged();
}

/**
 * Reads the archive's directory; entries are unpacked by {@link readText}.
 * @param {Uint8Array<ArrayBuffer>} bytes
 * @returns {Zip}
 */
export function openZip(bytes) {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const end = findEndOfDirectory(view);
	const names = new TextDecoder();
	/** @type {Zip} */
	const zip = new Map();
	try {
		let at = view.getUint32(end + 16, true);
		for (let n = view.getUint16(end + 10, true); n > 0; n--) {
			if (view.getUint32(at, true) !== DIRECTORY_ENTRY) throw damaged();
			const encrypted = view.getUint16(at + 8, true) & 1;
			const packedSize = view.getUint32(at + 20, true);
			const nameEnd = at + 46 + view.getUint16(at + 28, true);
			const name = names.decode(bytes.subarray(at + 46, nameEnd));
			const local = view.getUint32(at + 42, true);
			if (encrypted) throw passwordProtected();
			zip.set(keyOf(name), {
				method: view.getUint16(at + 10, true),
				size: view.getUint32(at + 24, true),
				data() {
					if (view.getUint32(local, true) !== LOCAL_ENTRY) throw damaged();
					const start =
						local +
						30 +
						view.getUint16(local + 26, true) +
						view.getUint16(local + 28, true);
					return bytes.subarray(start, start + packedSize);
				},
			});
			at = nameEnd + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
		}
	} catch (err) {
		throw err instanceof RangeError ? damaged() : err;
	}
	return zip;
}

export const passwordProtected = () =>
	new Error(
		"The file is password-protected. Save it without a password and import it again.",
	);

/**
 * @param {Zip} zip
 * @param {string} path
 */
export const hasEntry = (zip, path) => zip.has(keyOf(path));

/**
 * Unpacks a text entry piece by piece, so a big sheet never exists as one
 * string. A missing entry has no pieces.
 * @param {Zip} zip
 * @param {string} path
 * @returns {AsyncGenerator<string, void, void>}
 */
export async function* readText(zip, path) {
	const entry = zip.get(keyOf(path));
	if (!entry) return;
	if (entry.method !== 0 && entry.method !== 8) throw damaged();
	const decoder = new TextDecoder();
	let size = 0;
	/** @type {ReadableStream<Uint8Array>} */
	let stream;
	try {
		const packed = /** @type {Uint8Array<ArrayBuffer>} */ (entry.data());
		stream = /** @type {ReadableStream<Uint8Array<ArrayBuffer>>} */ (
			new Response(packed).body
		);
		if (entry.method === 8) {
			stream = stream.pipeThrough(
				/** @type {ReadableWritablePair<Uint8Array, Uint8Array>} */ (
					new DecompressionStream("deflate-raw")
				),
			);
		}
	} catch (err) {
		throw err instanceof RangeError ? damaged() : err;
	}
	const reader = stream.getReader();
	try {
		for (;;) {
			const { done, value } = await reader.read().catch(() => {
				throw damaged();
			});
			if (done) break;
			size += value.length;
			yield decoder.decode(value, { stream: true });
		}
	} finally {
		// The caller may stop early, once it has seen what it needs.
		reader.cancel().catch(() => {});
	}
	if (size !== entry.size) throw damaged();
}

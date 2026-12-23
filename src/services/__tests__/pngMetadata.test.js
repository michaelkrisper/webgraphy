import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { crc32, pngChunk, setPngBlobDpi, setPngDpi } from "../pngMetadata.js";
import { PNG_1X1, physOf, readChunks } from "./pngFixture.js";

describe("crc32", () => {
	it("matches the standard check value", () => {
		assert.equal(crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
	});

	it("reproduces the CRCs of a real PNG", () => {
		assert.deepEqual(
			readChunks(PNG_1X1).map((c) => c.type),
			["IHDR", "IDAT", "IEND"],
		);
	});
});

describe("pngChunk", () => {
	it("writes length, type, data and CRC", () => {
		const chunk = pngChunk("tEXt", new Uint8Array([1, 2, 3]));
		assert.deepEqual(
			Array.from(chunk.subarray(0, 11)),
			[0, 0, 0, 3, 0x74, 0x45, 0x58, 0x74, 1, 2, 3],
		);
		assert.equal(
			new DataView(chunk.buffer).getUint32(11),
			crc32(chunk.subarray(4, 11)),
		);
	});
});

describe("setPngDpi", () => {
	it("inserts pHYs right after IHDR in pixels per metre", () => {
		const out = setPngDpi(PNG_1X1, 300);
		assert.notEqual(out, null);
		const chunks = readChunks(out);
		assert.deepEqual(
			chunks.map((c) => c.type),
			["IHDR", "pHYs", "IDAT", "IEND"],
		);
		assert.equal(chunks[1].data.length, 9);
		assert.deepEqual(physOf(chunks[1]), { x: 11811, y: 11811, unit: 1 });
		// Everything else is carried over byte for byte.
		assert.deepEqual(
			Array.from(out.subarray(0, 33)),
			Array.from(PNG_1X1.subarray(0, 33)),
		);
		assert.equal(out?.length, PNG_1X1.length + 21);
	});

	it("replaces an existing pHYs instead of adding a second one", () => {
		const once = setPngDpi(PNG_1X1, 72);
		const twice = setPngDpi(once, 192);
		const phys = readChunks(twice).filter((c) => c.type === "pHYs");
		assert.equal(phys.length, 1);
		assert.equal(physOf(phys[0]).x, Math.round(192 / 0.0254));
	});

	it("refuses input that is not a PNG or a dpi that is not positive", () => {
		assert.equal(setPngDpi(new TextEncoder().encode("png"), 300), null);
		assert.equal(setPngDpi(PNG_1X1.subarray(0, 20), 300), null);
		assert.equal(setPngDpi(PNG_1X1, 0), null);
		assert.equal(setPngDpi(PNG_1X1, Number.NaN), null);
	});
});

describe("setPngBlobDpi", () => {
	it("tags a PNG blob", async () => {
		const out = await setPngBlobDpi(
			new Blob([PNG_1X1], { type: "image/png" }),
			96,
		);
		assert.equal(out.type, "image/png");
		const chunks = readChunks(new Uint8Array(await out.arrayBuffer()));
		assert.deepEqual(physOf(chunks[1]), { x: 3780, y: 3780, unit: 1 });
	});

	it("passes anything else through untouched", async () => {
		const blob = new Blob(["png"], { type: "image/png" });
		assert.equal(await setPngBlobDpi(blob, 300), blob);
	});
});

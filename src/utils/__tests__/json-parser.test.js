import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { parseJSON, previewJSON } from "../json-parser.js";

function createFile(content) {
	return new File([content], "test.json", { type: "application/json" });
}

describe("parseJSON", () => {
	it("should parse valid JSON correctly without settings", async () => {
		const jsonString = JSON.stringify([
			{ a: 1, b: "x" },
			{ a: 2, b: "y" },
		]);
		const file = createFile(jsonString);

		const result = await parseJSON(file);

		assert.deepEqual(result.columns, ["a", "b"]);
		assert.equal(result.rowCount, 2);
		assert.deepEqual(result.data[0], new Float64Array([1, 2]));
		// Without columnConfig, default parser is used (number). "x" and "y" are not parsed as numbers so they result in NaN
		assert.equal(Number.isNaN(result.data[1][0]), true);
		assert.equal(Number.isNaN(result.data[1][1]), true);
	});

	it("should parse categorical columns correctly with settings", async () => {
		const jsonString = JSON.stringify([
			{ a: 1, b: "x" },
			{ a: 2, b: "y" },
			{ a: 3, b: "x" },
		]);
		const file = createFile(jsonString);
		const settings = {
			columnConfigs: [{ index: 1, name: "b_cat", type: "categorical" }],
		};

		const result = await parseJSON(file, settings);

		assert.deepEqual(result.columns, ["a", "b_cat"]);
		assert.deepEqual(result.data[1], new Float64Array([0, 1, 0]));
		assert.equal(result.categoricalMaps[1].get("x"), 0);
		assert.equal(result.categoricalMaps[1].get("y"), 1);
	});

	it("should rename and ignore columns based on columnConfigs", async () => {
		const jsonString = JSON.stringify([{ a: 1, b: 2, c: 3 }]);
		const file = createFile(jsonString);

		const settings = {
			columnConfigs: [
				{ index: 0, name: "Alpha", type: "number" },
				{ index: 1, type: "ignore" },
				{ index: 2, name: "Charlie" },
			],
		};

		const result = await parseJSON(file, settings);

		assert.deepEqual(result.columns, ["Alpha", "Charlie"]);
		assert.equal(result.rowCount, 1);
		assert.equal(result.data.length, 2);
		assert.deepEqual(result.data[0], new Float64Array([1]));
		assert.deepEqual(result.data[1], new Float64Array([3]));
	});

	it("should handle comma as decimal point", async () => {
		const jsonString = JSON.stringify([{ val: "3,14" }]);
		const file = createFile(jsonString);

		const result = await parseJSON(file, { decimalPoint: "," });

		assert.deepEqual(result.data[0], new Float64Array([3.14]));
	});

	it("should handle missing keys as empty string resulting in NaN", async () => {
		const jsonString = '[{"a": 1}, {}]';
		const file = createFile(jsonString);

		const result = await parseJSON(file);

		assert.equal(result.data[0][0], 1);
		assert.equal(Number.isNaN(result.data[0][1]), true);
	});

	it("should handle explicit null values as empty string resulting in NaN", async () => {
		const jsonString = '[{"a": null}]';
		const file = createFile(jsonString);

		const result = await parseJSON(file);

		assert.equal(Number.isNaN(result.data[0][0]), true);
	});

	it("should throw an error for invalid JSON format", async () => {
		const file = createFile("{ invalid json }");

		await assert.rejects(parseJSON(file), /Invalid JSON format/);
	});

	it("should throw an error for non-array JSON", async () => {
		const file = createFile('{"a": 1}');

		await assert.rejects(
			parseJSON(file),
			/Invalid JSON format: Expected a non-empty array of objects/,
		);
	});

	it("should throw an error for empty array JSON", async () => {
		const file = createFile("[]");

		await assert.rejects(
			parseJSON(file),
			/Invalid JSON format: Expected a non-empty array of objects/,
		);
	});
});

describe("previewJSON", () => {
	it("re-serialises the first rows and flags truncation", async () => {
		const rows = Array.from({ length: 5 }, (_, i) => ({ i }));
		const res = await previewJSON(createFile(JSON.stringify(rows)), 3);
		assert.deepEqual(JSON.parse(res.preview), rows.slice(0, 3));
		assert.equal(res.previewTruncated, true);
	});

	it("wraps a single object and does not flag short input", async () => {
		const res = await previewJSON(createFile('{"a":1}'), 3);
		assert.deepEqual(JSON.parse(res.preview), [{ a: 1 }]);
		assert.equal(res.previewTruncated, false);
	});

	it("rejects invalid JSON with a readable message", async () => {
		await assert.rejects(
			previewJSON(createFile("{nope"), 3),
			/Invalid JSON format/,
		);
	});
});

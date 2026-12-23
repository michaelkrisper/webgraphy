import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { near } from "../../__tests__/assertions.js";

import { parseData, splitCSVLine } from "../data-parser.js";

function createMockFile(content, name, type) {
	const file = new File([content], name, { type });
	file.stream = () => ({
		getReader: () => {
			let done = false;
			return {
				read: async () => {
					if (done) return { done: true, value: undefined };
					done = true;
					return { done: false, value: new TextEncoder().encode(content) };
				},
			};
		},
	});
	file.text = async () => content;
	return file;
}

describe("data-parser", () => {
	it("should throw an error for unsupported file types", async () => {
		const file = createMockFile("content", "test.xml", "application/xml");
		await assert.rejects(
			parseData(file, "unsupported"),
			/Unsupported file type: unsupported/,
		);
	});

	it("should handle native Error instances in catch block", async () => {
		const mockFile = {
			name: "test.csv",
			stream: () => {
				throw new Error("File stream error");
			},
		};
		await assert.rejects(parseData(mockFile, "csv", {}), /File stream error/);
	});

	describe("CSV parsing", () => {
		it("should parse simple CSV data", async () => {
			const content = "Col1,Col2\n1.1,2.2\n3.3,4.4";
			const file = createMockFile(content, "test.csv", "text/csv");
			const datasets = await parseData(file, "csv", {
				delimiter: ",",
				decimalPoint: ".",
			});

			assert.equal(datasets.length, 1);
			assert.deepEqual(datasets[0].columns, ["Col1", "Col2"]);
			assert.equal(datasets[0].rowCount, 2);

			// data is relative to first point
			assert.equal(datasets[0].data[0].refPoint, 1.1);
			near(datasets[0].data[0].data[0], 0);
			near(datasets[0].data[0].data[1], 2.2);

			assert.equal(datasets[0].data[1].refPoint, 2.2);
			near(datasets[0].data[1].data[0], 0);
			near(datasets[0].data[1].data[1], 2.2);
		});

		it("should parse CSV with comma decimal point and semicolon delimiter", async () => {
			const content = "Col1;Col2\n1,1;2,2\n3,3;4,4";
			const file = createMockFile(content, "test.csv", "text/csv");
			const datasets = await parseData(file, "csv", {
				delimiter: ";",
				decimalPoint: ",",
			});

			assert.equal(datasets.length, 1);
			assert.equal(datasets[0].rowCount, 2);
			assert.equal(datasets[0].data[0].refPoint, 1.1);
		});

		it("should handle multi-character delimiters and quotes", async () => {
			const content = 'Col1||Col2\n"1.1"||"2.2"\n3.3||4.4';
			const file = createMockFile(content, "test.csv", "text/csv");
			const datasets = await parseData(file, "csv", {
				delimiter: "||",
				decimalPoint: ".",
			});

			assert.equal(datasets.length, 1);
			assert.equal(datasets[0].rowCount, 2);
			assert.equal(datasets[0].data[0].refPoint, 1.1);
		});

		it("should ignore lines with comment chars and skip start rows", async () => {
			const content =
				"# This is a comment\nSkip me\nCol1,Col2\n# Skip\n1.1,2.2\n3.3,4.4";
			const file = createMockFile(content, "test.csv", "text/csv");
			const datasets = await parseData(file, "csv", {
				delimiter: ",",
				decimalPoint: ".",
				commentChar: "#",
				startRow: 2,
			});

			assert.equal(datasets.length, 1);
			assert.deepEqual(datasets[0].columns, ["Col1", "Col2"]);
			assert.equal(datasets[0].rowCount, 2);
		});

		it("should handle empty CSV files", async () => {
			const file = createMockFile("", "empty.csv", "text/csv");
			await assert.rejects(parseData(file, "csv", {}), /Empty CSV file/);
		});

		it("should parse date formats", async () => {
			const content = "Date,Val\n2025-12-24,10\n2025-12-25,20";
			const file = createMockFile(content, "test.csv", "text/csv");
			const datasets = await parseData(file, "csv", {
				delimiter: ",",
				columnConfigs: [
					{ index: 0, name: "Date", type: "date", dateFormat: "YYYY-MM-DD" },
					{ index: 1, name: "Val", type: "numeric" },
				],
			});

			assert.equal(datasets.length, 1);
			assert.equal(
				datasets[0].data[0].refPoint,
				new Date(2025, 11, 24).getTime() / 1000,
			);
			assert.equal(datasets[0].data[0].isFloat64, true);
		});

		it("should parse categorical columns", async () => {
			const content = "Category,Val\nApple,10\nBanana,20\nApple,30";
			const file = createMockFile(content, "test.csv", "text/csv");
			const datasets = await parseData(file, "csv", {
				delimiter: ",",
				columnConfigs: [
					{ index: 0, name: "Category", type: "categorical" },
					{ index: 1, name: "Val", type: "numeric" },
				],
			});

			assert.equal(datasets.length, 1);
			const catCol = datasets[0].data[0];
			assert.deepEqual(catCol.categoryLabels, ["Apple", "Banana"]);
			assert.equal(catCol.refPoint, 0);
			assert.equal(catCol.data[0], 0);
			assert.equal(catCol.data[1], 1);
			assert.equal(catCol.data[2], 0);
		});

		it("should split by categorical columns", async () => {
			const content =
				"Device,Status,Val\nSensorA,OK,10\nSensorA,FAIL,20\nSensorB,OK,30\nSensorB,FAIL,40";
			const file = createMockFile(content, "test.csv", "text/csv");
			const datasets = await parseData(file, "csv", {
				delimiter: ",",
				splitByColumns: ["Device", "Status"],
				columnConfigs: [
					{ index: 0, name: "Device", type: "categorical" },
					{ index: 1, name: "Status", type: "categorical" },
					{ index: 2, name: "Val", type: "numeric" },
				],
			});

			assert.equal(datasets.length, 4);
			// Sorted by group name: "SensorA / FAIL", "SensorA / OK", "SensorB / FAIL", "SensorB / OK"
			assert.ok(datasets[0].name.includes("SensorA / FAIL"));
			assert.deepEqual(datasets[0].columns, ["Val"]); // Split cols are excluded
			assert.equal(datasets[0].rowCount, 1);
			assert.equal(datasets[0].data[0].refPoint, 20);

			assert.ok(datasets[1].name.includes("SensorA / OK"));
			assert.equal(datasets[1].data[0].refPoint, 10);
		});

		it("should ignore columns marked as ignore", async () => {
			const content = "Col1,IgnoreMe,Col3\n1,2,3\n4,5,6";
			const file = createMockFile(content, "test.csv", "text/csv");
			const datasets = await parseData(file, "csv", {
				delimiter: ",",
				columnConfigs: [
					{ index: 0, type: "numeric" },
					{ index: 1, type: "ignore" },
					{ index: 2, type: "numeric" },
				],
			});

			assert.equal(datasets.length, 1);
			assert.deepEqual(datasets[0].columns, ["Col1", "Col3"]);
		});
	});

	describe("JSON parsing", () => {
		it("should handle asynchronous errors from file.text()", async () => {
			const mockFile = {
				name: "test.json",
				text: async () => {
					throw new Error("File read error");
				},
			};
			await assert.rejects(parseData(mockFile, "json", {}), /File read error/);
		});

		it("should throw error for empty array JSON", async () => {
			const file = createMockFile("[]", "test.json", "application/json");
			await assert.rejects(
				parseData(file, "json", {}),
				/Invalid JSON format: Expected a non-empty array of objects/,
			);
		});

		it("should parse simple JSON data", async () => {
			const data = [
				{ Time: 10, Temp: 1.1 },
				{ Time: 20, Temp: 2.2 },
			];
			const file = createMockFile(
				JSON.stringify(data),
				"test.json",
				"application/json",
			);
			const datasets = await parseData(file, "json", {});

			assert.equal(datasets.length, 1);
			assert.deepEqual(datasets[0].columns, ["Time", "Temp"]);
			assert.equal(datasets[0].rowCount, 2);
			assert.equal(datasets[0].data[1].refPoint, 1.1);
		});

		it("should throw error for valid JSON that is not an array", async () => {
			const file = createMockFile(
				'{"not_an_array": true}',
				"test.json",
				"application/json",
			);
			await assert.rejects(
				parseData(file, "json", {}),
				/Invalid JSON format: Expected a non-empty array of objects/,
			);
		});

		it("should throw error for invalid JSON format", async () => {
			const file = createMockFile("[not json]", "test.json", "application/json");
			await assert.rejects(parseData(file, "json", {}), /Invalid JSON format: /);
		});

		it("should handle parsing configurations in JSON", async () => {
			const data = [
				{ Date: "2025-12-24", Category: "A", Value: "1,1" },
				{ Date: "2025-12-25", Category: "B", Value: "2,2" },
			];
			const file = createMockFile(
				JSON.stringify(data),
				"test.json",
				"application/json",
			);
			const datasets = await parseData(file, "json", {
				decimalPoint: ",",
				columnConfigs: [
					{ index: 0, name: "Date", type: "date", dateFormat: "YYYY-MM-DD" },
					{ index: 1, name: "Category", type: "categorical" },
					{ index: 2, name: "Value", type: "numeric" },
				],
			});

			assert.equal(datasets.length, 1);
			assert.equal(
				datasets[0].data[0].refPoint,
				new Date(2025, 11, 24).getTime() / 1000,
			);
			assert.deepEqual(datasets[0].data[1].categoryLabels, ["A", "B"]);
			assert.equal(datasets[0].data[2].refPoint, 1.1);
		});
	});

	describe("splitCSVLine", () => {
		it("should split line with single-character delimiter", () => {
			assert.deepEqual(splitCSVLine("a,b,c", ","), ["a", "b", "c"]);
		});

		it("should handle empty fields", () => {
			assert.deepEqual(splitCSVLine("a,,c", ","), ["a", "", "c"]);
			assert.deepEqual(splitCSVLine(",b,", ","), ["", "b", ""]);
		});

		it("should respect quotes for single-character delimiters", () => {
			assert.deepEqual(splitCSVLine('a,"b,c",d', ","), ["a", '"b,c"', "d"]);
		});

		it("should keep a quoted field that starts the line", () => {
			assert.deepEqual(splitCSVLine('"a,b",c', ","), ['"a,b"', "c"]);
		});

		it("should not split on a delimiter that is the quoted field content", () => {
			assert.deepEqual(splitCSVLine('a,",",b', ","), ["a", '","', "b"]);
		});

		it("should handle multi-character delimiters using fallback split", () => {
			assert.deepEqual(splitCSVLine("a||b||c", "||"), ["a", "b", "c"]);
		});

		it("should handle empty strings", () => {
			assert.deepEqual(splitCSVLine("", ","), [""]);
		});

		it("should not let an unbalanced quote swallow the next cells", () => {
			assert.deepEqual(splitCSVLine('a,"b,c', ","), ["a", '"b', "c"]);
		});
	});
});

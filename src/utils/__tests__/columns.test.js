import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { getColumnIndex } from "../columns.js";

describe("getColumnIndex", () => {
	const mockDataset = (columns, id = "test-ds") => ({
		id,
		name: "Test Dataset",
		columns,
		data: [],
		rowCount: 0,
		xAxisColumn: columns[0] || "",
		xAxisId: "axis-1",
	});

	it("should return the correct index for an exact match", () => {
		const ds = mockDataset(["Timestamp", "Value", "Status"]);
		assert.equal(getColumnIndex(ds, "Value"), 1);
		assert.equal(getColumnIndex(ds, "Timestamp"), 0);
		assert.equal(getColumnIndex(ds, "Status"), 2);
	});

	it("should return the correct index for a suffix match", () => {
		const ds = mockDataset(["A: Time", "B: Temperature", "C: Humidity"]);
		assert.equal(getColumnIndex(ds, "Time"), 0);
		assert.equal(getColumnIndex(ds, "Temperature"), 1);
		assert.equal(getColumnIndex(ds, "Humidity"), 2);
	});

	it("should return -1 if the column is not found", () => {
		const ds = mockDataset(["A", "B", "C"]);
		assert.equal(getColumnIndex(ds, "D"), -1);
	});

	it("should resolve independently per dataset", () => {
		const ds1 = mockDataset(["A", "B", "C"], "ds1");
		const ds2 = mockDataset(["X", "Y", "Z"], "ds2");

		assert.equal(getColumnIndex(ds1, "A"), 0);
		assert.equal(getColumnIndex(ds2, "A"), -1);
		assert.equal(getColumnIndex(ds2, "X"), 0);
	});

	it("should handle edge case where columnName is empty", () => {
		const ds = mockDataset(["A", "B", ""]);
		assert.equal(getColumnIndex(ds, ""), 2);
	});

	it("should prioritize exact match over suffix match", () => {
		const ds = mockDataset(["Time", "A: Time"]);
		// indexOf is called first, finding 'Time' at index 0
		assert.equal(getColumnIndex(ds, "Time"), 0);
	});

	it("should handle suffix match when exact match is also present but later", () => {
		const ds = mockDataset(["A: Time", "Time"]);
		// indexOf will find 'Time' at index 1 first
		assert.equal(getColumnIndex(ds, "Time"), 1);
	});
});

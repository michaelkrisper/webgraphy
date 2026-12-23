import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
	autoYAxisTitle,
	customYAxisTitle,
	yAxisTitleParts,
	yAxisTitleText,
} from "../yAxisTitle.js";

const temp = { name: "Temp", yColumn: "t", lineColor: "red" };
const dew = { name: "", yColumn: "Dew", lineColor: "blue" };

describe("yAxisTitle", () => {
	it("joins the series names, falling back to the column", () => {
		assert.equal(autoYAxisTitle([temp, dew]), "Temp / Dew");
		assert.equal(autoYAxisTitle([]), "");
	});

	it("shows a custom title over the automatic one", () => {
		assert.equal(yAxisTitleText("Air", [temp, dew]), "Air");
		assert.equal(yAxisTitleText(undefined, [temp, dew]), "Temp / Dew");
		assert.equal(yAxisTitleText("", [temp]), "Temp");
	});

	it("colours each automatic part by its series", () => {
		assert.deepEqual(yAxisTitleParts(undefined, [temp, dew], "#444"), [
			{ text: "Temp", color: "red" },
			{ text: "Dew", color: "blue" },
		]);
		assert.deepEqual(
			yAxisTitleParts(undefined, [{ name: "X", yColumn: "x" }], "#444"),
			[{ text: "X", color: "#444" }],
		);
	});

	it("colours a custom title by a shared series colour, else the label colour", () => {
		assert.deepEqual(
			yAxisTitleParts("Air", [temp, { ...dew, lineColor: "red" }], "#444"),
			[{ text: "Air", color: "red" }],
		);
		assert.deepEqual(yAxisTitleParts("Air", [temp, dew], "#444"), [
			{ text: "Air", color: "#444" },
		]);
		assert.deepEqual(yAxisTitleParts("Air", [], "#444"), [
			{ text: "Air", color: "#444" },
		]);
	});

	it("stores what was typed unless it is blank or the automatic title", () => {
		assert.equal(customYAxisTitle("  Air ", [temp, dew]), "Air");
		assert.equal(customYAxisTitle("   ", [temp, dew]), undefined);
		assert.equal(customYAxisTitle("Temp / Dew", [temp, dew]), undefined);
	});
});

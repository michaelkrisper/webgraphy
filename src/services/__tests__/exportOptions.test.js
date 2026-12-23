import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { near } from "../../__tests__/assertions.js";

import {
	buildExportRequest,
	canvasLimitError,
	DEFAULT_EXPORT_OPTIONS,
	effectiveUnit,
	exportThemeName,
	loadExportOptions,
	MAX_CANVAS_SIDE,
	mmToPx,
	resolveExportSize,
	saveExportOptions,
	validateExportOptions,
} from "../exportOptions.js";

const memoryStorage = () => {
	const data = new Map();
	return {
		getItem: (k) => data.get(k) ?? null,
		setItem: (k, v) => void data.set(k, v),
		data,
	};
};

const opts = (o = {}) => ({
	...DEFAULT_EXPORT_OPTIONS,
	...o,
});
const view = { width: 900, height: 600 };

describe("export option persistence", () => {
	it("returns the defaults when nothing is stored", () => {
		assert.deepEqual(loadExportOptions(memoryStorage()), DEFAULT_EXPORT_OPTIONS);
	});

	it("round-trips the last used options", () => {
		const storage = memoryStorage();
		const chosen = opts({
			format: "svg",
			preset: "custom",
			customWidth: 170,
			customHeight: 90,
			customUnit: "mm",
			dpi: 600,
			scale: 3,
			legend: false,
			legendPosition: "outside-right",
			title: "Run 7",
			transparent: true,
			theme: "current",
		});
		saveExportOptions(chosen, storage);
		assert.deepEqual(loadExportOptions(storage), chosen);
	});

	it("falls back field by field on invalid stored values", () => {
		const storage = memoryStorage();
		storage.setItem(
			"webgraphy-export-options",
			JSON.stringify({
				format: "gif",
				preset: "1920x1080",
				scale: 5,
				dpi: 5,
				customWidth: "wide",
				legendPosition: "center",
				title: 42,
				transparent: true,
				theme: "matrix",
			}),
		);
		assert.deepEqual(
			loadExportOptions(storage),
			opts({ preset: "1920x1080", transparent: true }),
		);
	});

	it("survives corrupt JSON and a throwing storage", () => {
		const storage = memoryStorage();
		storage.setItem("webgraphy-export-options", "{nope");
		assert.deepEqual(loadExportOptions(storage), DEFAULT_EXPORT_OPTIONS);
		const throwing = {
			getItem: () => {
				throw new Error("denied");
			},
			setItem: () => {
				throw new Error("quota");
			},
		};
		assert.deepEqual(loadExportOptions(throwing), DEFAULT_EXPORT_OPTIONS);
		saveExportOptions(DEFAULT_EXPORT_OPTIONS, throwing);
	});

	it("defaults the export theme to Light, the publication case", () => {
		assert.equal(DEFAULT_EXPORT_OPTIONS.theme, "light");
	});
});

describe("export size math", () => {
	it("converts millimetres at a dpi", () => {
		assert.equal(mmToPx(25.4, 300), 300);
		near(mmToPx(85, 96), 321.26, 2);
	});

	it("uses the on-screen size for the current view, times the scale", () => {
		assert.deepEqual(
			resolveExportSize(opts({ preset: "view", scale: 2 }), view),
			{
				width: 900,
				height: 600,
				pixelWidth: 1800,
				pixelHeight: 1200,
				pixelRatio: 2,
			},
		);
	});

	it("resolves a pixel preset", () => {
		const s = resolveExportSize(opts({ preset: "1920x1080", scale: 1 }), view);
		assert.deepEqual(
			[s.width, s.height, s.pixelWidth, s.pixelHeight],
			[1920, 1080, 1920, 1080],
		);
		assert.equal(s.physical, undefined);
	});

	it("lays a journal column out at 96 dpi and rasterises at the chosen dpi", () => {
		const s = resolveExportSize(
			opts({ preset: "journal-single", dpi: 300, scale: 3 }),
			view,
		);
		near(s.width, 321.26, 2);
		near(s.height, 241.89, 2);
		// 85 mm × 64 mm at 300 dpi; the px scale factor does not apply.
		assert.equal(s.pixelWidth, 1004);
		assert.equal(s.pixelHeight, 756);
		near(s.pixelRatio, 3.125);
		assert.deepEqual(s.physical, { widthMm: 85, heightMm: 64 });
		assert.equal(Math.round(s.width * s.pixelRatio), s.pixelWidth);
	});

	it("resolves the double column preset", () => {
		const s = resolveExportSize(
			opts({ preset: "journal-double", dpi: 600 }),
			view,
		);
		assert.equal(s.pixelWidth, Math.round((178 / 25.4) * 600));
		assert.deepEqual(s.physical, { widthMm: 178, heightMm: 110 });
	});

	it("resolves custom sizes in px and mm", () => {
		const px = resolveExportSize(
			opts({ preset: "custom", customWidth: 640.4, customHeight: 480, scale: 2 }),
			view,
		);
		assert.deepEqual([px.width, px.pixelWidth], [640, 1280]);
		const mm = resolveExportSize(
			opts({
				preset: "custom",
				customUnit: "mm",
				customWidth: 50.8,
				customHeight: 25.4,
				dpi: 150,
			}),
			view,
		);
		assert.deepEqual([mm.pixelWidth, mm.pixelHeight], [300, 150]);
		assert.deepEqual([mm.width, mm.height], [192, 96]);
	});

	it("reports the unit a preset is given in", () => {
		assert.equal(effectiveUnit(opts({ preset: "view" })), "px");
		assert.equal(effectiveUnit(opts({ preset: "journal-double" })), "mm");
		assert.equal(
			effectiveUnit(opts({ preset: "custom", customUnit: "mm" })),
			"mm",
		);
	});
});

describe("canvas limits", () => {
	it("allows sizes within the limits", () => {
		assert.equal(canvasLimitError(MAX_CANVAS_SIDE, MAX_CANVAS_SIDE), null);
	});

	it("rejects a side beyond the limit", () => {
		assert.match(canvasLimitError(MAX_CANVAS_SIDE + 1, 10), /16384 px per side/);
	});

	it("rejects an area beyond the limit", () => {
		assert.match(
			canvasLimitError(3000, 3000, { maxSide: 32767, maxArea: 8_000_000 }),
			/3000 × 3000 px exceeds the browser limit of 8 megapixels/,
		);
	});
});

describe("validateExportOptions", () => {
	it("accepts the defaults", () => {
		assert.equal(validateExportOptions(DEFAULT_EXPORT_OPTIONS, view), null);
	});

	it("rejects custom sizes below the minimum or not numbers", () => {
		assert.match(
			validateExportOptions(opts({ preset: "custom", customWidth: 20 }), view),
			/at least 100 px/,
		);
		assert.match(
			validateExportOptions(
				opts({ preset: "custom", customUnit: "mm", customHeight: Number.NaN }),
				view,
			),
			/at least 20 mm/,
		);
	});

	it("checks the dpi only where it applies", () => {
		const bad = { dpi: 10, preset: "journal-single" };
		assert.match(
			validateExportOptions(opts({ ...bad, format: "png" }), view),
			/between 72 and 1200 dpi/,
		);
		assert.equal(
			validateExportOptions(opts({ ...bad, format: "svg" }), view),
			null,
		);
	});

	it("flags a PNG past the canvas limit but not the same SVG", () => {
		const huge = opts({
			preset: "custom",
			customWidth: 8000,
			customHeight: 6000,
			scale: 3,
		});
		assert.match(
			validateExportOptions({ ...huge, format: "png" }, view),
			/Image too large: 24000 × 18000 px/,
		);
		assert.equal(validateExportOptions({ ...huge, format: "svg" }, view), null);
	});
});

describe("buildExportRequest", () => {
	it("carries size, legend, title and background", () => {
		assert.deepEqual(
			buildExportRequest(
				opts({
					format: "png",
					preset: "1200x800",
					scale: 3,
					legendPosition: "bottom-left",
					title: "  Title  ",
					transparent: true,
				}),
				view,
			),
			{
				format: "png",
				width: 1200,
				height: 800,
				pixelRatio: 3,
				physical: undefined,
				title: "Title",
				legend: "bottom-left",
				transparent: true,
			},
		);
	});

	it("leaves the legend out when it is switched off", () => {
		assert.equal(buildExportRequest(opts({ legend: false }), view).legend, null);
	});
});

describe("exportThemeName", () => {
	it("draws in Light unless the current theme is chosen", () => {
		assert.equal(exportThemeName("light", "matrix"), "light");
		assert.equal(exportThemeName("current", "matrix"), "matrix");
		assert.equal(exportThemeName("current", "light"), "light");
	});
});

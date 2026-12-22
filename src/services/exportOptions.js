/** @import { ThemeName } from "../themes.js" */
/** @import { ImageExportRequest } from "./export.js" */

/** @typedef {"svg" | "png"} ImageFormat */
/**
 * "light" is the publication case; "current" draws in the on-screen theme.
 * @typedef {"light" | "current"} ExportTheme
 */
/** @typedef {"px" | "mm"} SizeUnit */
/**
 * @typedef {(
 *   | "auto"
 *   | "top-right"
 *   | "top-left"
 *   | "bottom-right"
 *   | "bottom-left"
 *   | "outside-right"
 * )} LegendPosition
 */
/**
 * @typedef {(
 *   | "view"
 *   | "1200x800"
 *   | "1920x1080"
 *   | "journal-single"
 *   | "journal-double"
 *   | "custom"
 * )} SizePresetId
 */

/**
 * @typedef {object} SizePreset
 * @property {SizePresetId} id
 * @property {string} label
 * @property {{ width: number; height: number; unit: SizeUnit }} [size] Absent for "view" (the plot's on-screen size) and "custom".
 */

// Common journal column widths; the heights keep a print-friendly ~4:3 / ~16:10.
/** @type {SizePreset[]} */
export const SIZE_PRESETS = [
	{ id: "view", label: "Current view" },
	{
		id: "1200x800",
		label: "1200 × 800 px",
		size: { width: 1200, height: 800, unit: "px" },
	},
	{
		id: "1920x1080",
		label: "1920 × 1080 px",
		size: { width: 1920, height: 1080, unit: "px" },
	},
	{
		id: "journal-single",
		label: "Journal single column (85 × 64 mm)",
		size: { width: 85, height: 64, unit: "mm" },
	},
	{
		id: "journal-double",
		label: "Journal double column (178 × 110 mm)",
		size: { width: 178, height: 110, unit: "mm" },
	},
	{ id: "custom", label: "Custom…" },
];

export const PNG_SCALES = /** @type {const} */ ([1, 2, 3]);
/** @typedef {(typeof PNG_SCALES)[number]} PngScale */

/**
 * @typedef {object} ImageExportOptions
 * @property {ImageFormat} format
 * @property {SizePresetId} preset
 * @property {number} customWidth
 * @property {number} customHeight
 * @property {SizeUnit} customUnit
 * @property {number} dpi Print resolution for millimetre sizes (PNG pixel density).
 * @property {PngScale} scale Pixel ratio for pixel sizes (PNG only).
 * @property {boolean} legend
 * @property {LegendPosition} legendPosition
 * @property {string} title
 * @property {boolean} transparent
 * @property {ExportTheme} theme
 */

/** @type {ImageExportOptions} */
export const DEFAULT_EXPORT_OPTIONS = {
	format: "png",
	preset: "view",
	customWidth: 1200,
	customHeight: 800,
	customUnit: "px",
	dpi: 300,
	scale: 2,
	legend: true,
	legendPosition: "auto",
	title: "",
	transparent: false,
	theme: "light",
};

export const MIN_DPI = 72;
export const MAX_DPI = 1200;
/** Smallest plot the layout can still draw axes into. */
export const MIN_SIZE_PX = 100;
export const MIN_SIZE_MM = 20;
/** CSS reference resolution: 1 in = 96 px. */
export const CSS_DPI = 96;
const MM_PER_INCH = 25.4;

// Chromium/Firefox reject canvases beyond 32767 px per side or ~268 M px area;
// Safari is stricter per side, so 16384 is the safe common side bound.
export const MAX_CANVAS_SIDE = 16384;
export const MAX_CANVAS_AREA = 268_435_456;

const STORAGE_KEY = "webgraphy-export-options";

const d = DEFAULT_EXPORT_OPTIONS;
const PRESET_IDS = SIZE_PRESETS.map((p) => p.id);
/** @type {LegendPosition[]} */
const LEGEND_POSITIONS = [
	"auto",
	"top-right",
	"top-left",
	"bottom-right",
	"bottom-left",
	"outside-right",
];

/**
 * @template T
 * @param {unknown} v
 * @param {readonly T[]} allowed
 * @param {T} fallback
 * @returns {T}
 */
const oneOf = (v, allowed, fallback) =>
	allowed.includes(/** @type {T} */ (v)) ? /** @type {T} */ (v) : fallback;
/**
 * @param {unknown} v
 * @param {number} min
 * @param {number} max
 * @param {number} fallback
 */
const inRange = (v, min, max, fallback) =>
	typeof v === "number" && Number.isFinite(v) && v >= min && v <= max
		? v
		: fallback;
/**
 * @param {unknown} v
 * @param {boolean} fallback
 */
const bool = (v, fallback) => (typeof v === "boolean" ? v : fallback);

/**
 * @param {Record<string, unknown>} o
 * @returns {ImageExportOptions}
 */
const parseOptions = (o) => ({
	format: oneOf(o.format, /** @type {const} */ (["svg", "png"]), d.format),
	preset: oneOf(o.preset, PRESET_IDS, d.preset),
	customWidth: inRange(o.customWidth, 1, 100_000, d.customWidth),
	customHeight: inRange(o.customHeight, 1, 100_000, d.customHeight),
	customUnit: oneOf(
		o.customUnit,
		/** @type {const} */ (["px", "mm"]),
		d.customUnit,
	),
	dpi: inRange(o.dpi, MIN_DPI, MAX_DPI, d.dpi),
	scale: oneOf(o.scale, PNG_SCALES, d.scale),
	legend: bool(o.legend, d.legend),
	legendPosition: oneOf(o.legendPosition, LEGEND_POSITIONS, d.legendPosition),
	title: typeof o.title === "string" ? o.title.slice(0, 500) : d.title,
	transparent: bool(o.transparent, d.transparent),
	theme: oneOf(o.theme, /** @type {const} */ (["light", "current"]), d.theme),
});

/**
 * The theme an export is drawn in, given the one on screen.
 * @param {ExportTheme} choice
 * @param {ThemeName} current
 * @returns {ThemeName}
 */
export const exportThemeName = (choice, current) =>
	choice === "current" ? current : "light";

/**
 * Last used options; unknown or corrupt entries fall back field by field.
 * @param {Pick<Storage, "getItem"> | undefined} [storage]
 * @returns {ImageExportOptions}
 */
export function loadExportOptions(storage = globalThis.localStorage) {
	try {
		const raw = storage?.getItem(STORAGE_KEY);
		if (!raw) return { ...d };
		/** @type {unknown} */
		const parsed = JSON.parse(raw);
		if (typeof parsed !== "object" || parsed === null) return { ...d };
		return parseOptions(/** @type {Record<string, unknown>} */ (parsed));
	} catch {
		return { ...d };
	}
}

/**
 * @param {ImageExportOptions} options
 * @param {Pick<Storage, "setItem"> | undefined} [storage]
 * @returns {void}
 */
export function saveExportOptions(options, storage = globalThis.localStorage) {
	try {
		storage?.setItem(STORAGE_KEY, JSON.stringify(options));
	} catch {
		// Quota or privacy mode: forgetting the options is harmless.
	}
}

/**
 * @param {number} mm
 * @param {number} dpi
 */
export const mmToPx = (mm, dpi) => (mm / MM_PER_INCH) * dpi;

/**
 * @typedef {object} ResolvedExportSize
 * @property {number} width Layout size in CSS px (the SVG viewBox).
 * @property {number} height
 * @property {number} pixelWidth Rasterised PNG size in device pixels.
 * @property {number} pixelHeight
 * @property {number} pixelRatio
 * @property {{ widthMm: number; heightMm: number }} [physical] Set for millimetre sizes: the SVG's physical width/height.
 */

/**
 * Turns the chosen size into a layout size plus PNG pixel size. Millimetre
 * sizes lay out at the CSS reference 96 dpi, so a 12 px label prints at 9 pt
 * whatever the dpi, and the dpi only sets the rasterised pixel density.
 * @param {ImageExportOptions} options
 * @param {{ width: number; height: number }} view
 * @returns {ResolvedExportSize}
 */
export function resolveExportSize(options, view) {
	const preset = SIZE_PRESETS.find((p) => p.id === options.preset);
	const size =
		options.preset === "view"
			? {
					width: view.width,
					height: view.height,
					unit: /** @type {const} */ ("px"),
				}
			: options.preset === "custom" || !preset?.size
				? {
						width: options.customWidth,
						height: options.customHeight,
						unit: options.customUnit,
					}
				: preset.size;

	if (size.unit === "mm") {
		const width = mmToPx(size.width, CSS_DPI);
		const height = mmToPx(size.height, CSS_DPI);
		return {
			width,
			height,
			pixelWidth: Math.round(mmToPx(size.width, options.dpi)),
			pixelHeight: Math.round(mmToPx(size.height, options.dpi)),
			pixelRatio: options.dpi / CSS_DPI,
			physical: { widthMm: size.width, heightMm: size.height },
		};
	}
	const width = Math.round(size.width);
	const height = Math.round(size.height);
	return {
		width,
		height,
		pixelWidth: Math.round(width * options.scale),
		pixelHeight: Math.round(height * options.scale),
		pixelRatio: options.scale,
	};
}

/**
 * A message naming the violated limit, or null when the canvas is allowed.
 * @param {number} pixelWidth
 * @param {number} pixelHeight
 * @returns {string | null}
 */
export function canvasLimitError(
	pixelWidth,
	pixelHeight,
	limits = { maxSide: MAX_CANVAS_SIDE, maxArea: MAX_CANVAS_AREA },
) {
	const size = `${pixelWidth} × ${pixelHeight} px`;
	if (Math.max(pixelWidth, pixelHeight) > limits.maxSide)
		return `Image too large: ${size} exceeds the browser limit of ${limits.maxSide} px per side. Choose a smaller size, scale or dpi.`;
	if (pixelWidth * pixelHeight > limits.maxArea)
		return `Image too large: ${size} exceeds the browser limit of ${Math.round(limits.maxArea / 1e6)} megapixels. Choose a smaller size, scale or dpi.`;
	return null;
}

/**
 * Validation message for the size fields, or null when they are usable.
 * @param {ImageExportOptions} options
 * @returns {string | null}
 */
export function sizeFieldError(options) {
	if (options.preset !== "custom") return null;
	const min = options.customUnit === "mm" ? MIN_SIZE_MM : MIN_SIZE_PX;
	const { customWidth: w, customHeight: h } = options;
	if (!Number.isFinite(w) || !Number.isFinite(h) || w < min || h < min)
		return `Width and height must be at least ${min} ${options.customUnit}.`;
	return null;
}

/**
 * The size unit the chosen preset (or the custom size) is given in.
 * @param {ImageExportOptions} options
 * @returns {SizeUnit}
 */
export const effectiveUnit = (options) =>
	options.preset === "custom"
		? options.customUnit
		: (SIZE_PRESETS.find((p) => p.id === options.preset)?.size?.unit ?? "px");

/**
 * First problem that blocks the export, or null when it can proceed.
 * @param {ImageExportOptions} options
 * @param {{ width: number; height: number }} view
 * @returns {string | null}
 */
export function validateExportOptions(options, view) {
	const sizeError = sizeFieldError(options);
	if (sizeError) return sizeError;
	if (options.format !== "png") return null;
	if (
		effectiveUnit(options) === "mm" &&
		!(options.dpi >= MIN_DPI && options.dpi <= MAX_DPI)
	)
		return `Resolution must be between ${MIN_DPI} and ${MAX_DPI} dpi.`;
	const size = resolveExportSize(options, view);
	return canvasLimitError(size.pixelWidth, size.pixelHeight);
}

/**
 * The request `exportImage` takes, for these options.
 * @param {ImageExportOptions} options
 * @param {{ width: number; height: number }} view
 * @returns {ImageExportRequest}
 */
export function buildExportRequest(options, view) {
	const size = resolveExportSize(options, view);
	return {
		format: options.format,
		width: size.width,
		height: size.height,
		pixelRatio: size.pixelRatio,
		physical: size.physical,
		title: options.title.trim(),
		legend: options.legend ? options.legendPosition : null,
		transparent: options.transparent,
	};
}

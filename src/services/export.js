/** @import { Theme } from "../themes.js" */
import { chooseSaveTarget } from "../utils/fileAccess.js";
/** @import { FileTypeFilter } from "../utils/fileAccess.js" */
/** @import { TextMeasurer } from "./exportLayout.js" */
import { embeddedFontCss, waitForFonts } from "./exportFonts.js";
import { CSS_DPI, canvasLimitError } from "./exportOptions.js";
/**
 * @import {
 *   Dataset,
 *   SeriesConfig,
 *   XAxisConfig,
 *   YAxisConfig,
 * } from "./persistence.js"
 */
import { setPngBlobDpi } from "./pngMetadata.js";
import { exportToSVG } from "./svgExport.js";
/** @import { SvgExportOptions } from "./svgExport.js" */

/** The requested image is beyond what the browser can allocate as a canvas. */
export class CanvasSizeError extends Error {
	name = "CanvasSizeError";
}

/**
 * Draws `svgString` onto a canvas of `width`×`height` layout px at
 * `pixelRatio`. Rejects with CanvasSizeError past the browser's canvas limits.
 * @param {string} svgString
 * @param {number} width
 * @param {number} height
 * @param {number} pixelRatio
 * @param {string | null} background
 * @returns {Promise<HTMLCanvasElement>}
 */
const rasterize = (svgString, width, height, pixelRatio, background) => {
	const pixelWidth = Math.round(width * pixelRatio);
	const pixelHeight = Math.round(height * pixelRatio);
	const limit = canvasLimitError(pixelWidth, pixelHeight);
	if (limit) return Promise.reject(new CanvasSizeError(limit));
	return new Promise((resolve, reject) => {
		const canvas = document.createElement("canvas");
		canvas.width = pixelWidth;
		canvas.height = pixelHeight;
		const ctx = canvas.getContext("2d");
		if (!ctx) {
			reject(new Error("Could not get 2D context"));
			return;
		}
		ctx.scale(pixelWidth / width, pixelHeight / height);
		const img = new Image(),
			svgBlob = new Blob([svgString], { type: "image/svg+xml;charset=utf-8" }),
			url = URL.createObjectURL(svgBlob);
		img.onload = async () => {
			// The embedded fonts decode with the image; decode() settles once
			// they have, so no label is drawn in a fallback face.
			await img.decode?.().catch(() => {});
			if (background) {
				ctx.fillStyle = background;
				ctx.fillRect(0, 0, width, height);
			}
			ctx.drawImage(img, 0, 0, width, height);
			URL.revokeObjectURL(url);
			resolve(canvas);
		};
		img.onerror = () => {
			URL.revokeObjectURL(url);
			reject(new Error("Failed to load SVG into image for PNG export"));
		};
		img.src = url;
	});
};

/**
 * @param {Dataset[]} datasets
 * @param {SeriesConfig[]} series
 * @param {XAxisConfig[]} xAxes
 * @param {YAxisConfig[]} yAxes
 * @param {number} width
 * @param {number} height
 * @param {Theme} theme
 * @param {number} pixelRatio device pixels per layout px
 * @param {SvgExportOptions} options
 */
const renderPNGCanvas = (
	datasets,
	series,
	xAxes,
	yAxes,
	width,
	height,
	theme,
	pixelRatio,
	options,
) => {
	const svgString = exportToSVG(
		datasets,
		series,
		xAxes,
		yAxes,
		width,
		height,
		theme,
		options,
	);
	return rasterize(
		svgString,
		width,
		height,
		pixelRatio,
		options.transparent ? null : theme.plotBg,
	);
};

/**
 * Measures with the theme font through a 2D canvas; estimates without one.
 * @param {string} fontFamily
 * @returns {TextMeasurer | undefined}
 */
const canvasMeasurer = (fontFamily) => {
	const ctx = document.createElement("canvas").getContext?.("2d");
	if (!ctx) return undefined;
	return (text, fontPx, bold) => {
		ctx.font = `${bold ? "bold " : ""}${fontPx}px ${fontFamily}`;
		return ctx.measureText(text).width;
	};
};

/**
 * @typedef {object} PlotSnapshot
 * @property {Dataset[]} datasets
 * @property {SeriesConfig[]} series
 * @property {XAxisConfig[]} xAxes
 * @property {YAxisConfig[]} yAxes
 */

/**
 * @typedef {object} ImageExportRequestOwn
 * @property {"svg" | "png"} format
 * @property {number} width Layout size in CSS px.
 * @property {number} height
 * @property {number} pixelRatio PNG device pixels per layout px.
 * @property {string} [fileName]
 */

/**
 * @typedef {Pick<SvgExportOptions, "title" | "legend" | "transparent" | "physical"> & ImageExportRequestOwn} ImageExportRequest
 */

/** @type {Record<ImageExportRequest["format"], FileTypeFilter>} */
export const IMAGE_FILE_TYPES = {
	png: { description: "PNG image", accept: { "image/png": [".png"] } },
	svg: { description: "SVG image", accept: { "image/svg+xml": [".svg"] } },
};

/** @param {ImageExportRequest} options */
function checkCanvasLimit({ format, width, height, pixelRatio }) {
	if (format !== "png") return;
	const limit = canvasLimitError(
		Math.round(width * pixelRatio),
		Math.round(height * pixelRatio),
	);
	if (limit) throw new CanvasSizeError(limit);
}

/**
 * Saves an SVG or PNG of the plot where the user picks, or as a download.
 * The picker comes first, as it needs the click's user activation.
 * Cancelling it is silent; a PNG beyond the
 * browser's canvas limits rejects with CanvasSizeError before it opens.
 * @param {PlotSnapshot} plot
 * @param {ImageExportRequest} request
 * @param {Theme} theme
 * @returns {Promise<void>}
 */
export async function exportImage(plot, request, theme) {
	checkCanvasLimit(request);
	const target = await chooseSaveTarget(
		`${request.fileName ?? "webgraphy-export"}.${request.format}`,
		IMAGE_FILE_TYPES[request.format],
	);
	if (!target) return;
	await target.write(await renderImage(plot, request, theme));
}

/**
 * Draws an SVG or PNG of the plot, with the theme font embedded and loaded
 * first. Rejects with CanvasSizeError when a PNG would exceed the browser's
 * canvas limits.
 * @param {PlotSnapshot} plot
 * @param {ImageExportRequest} request
 * @param {Theme} theme
 * @returns {Promise<Blob>}
 */
export async function renderImage(plot, request, theme) {
	checkCanvasLimit(request);
	const { format, width, height, pixelRatio } = request;
	const [fontFaceCss] = await Promise.all([
		embeddedFontCss(theme.fontFamily),
		waitForFonts(theme.fontFamily),
	]);
	/** @type {SvgExportOptions} */
	const options = {
		title: request.title,
		legend: request.legend,
		transparent: request.transparent,
		physical: request.physical,
		fontFaceCss,
		measureText: canvasMeasurer(theme.fontFamily),
	};
	const { datasets, series, xAxes, yAxes } = plot;
	if (format === "svg") {
		const svg = exportToSVG(
			datasets,
			series,
			xAxes,
			yAxes,
			width,
			height,
			theme,
			options,
		);
		return new Blob([svg], { type: "image/svg+xml" });
	}
	const canvas = await renderPNGCanvas(
		datasets,
		series,
		xAxes,
		yAxes,
		width,
		height,
		theme,
		pixelRatio,
		options,
	);
	// toBlob, not toDataURL: a large PNG as a base64 string can exceed the
	// engine's maximum string length.
	const blob = await /** @type {Promise<Blob | null>} */ (
		new Promise((resolve) => canvas.toBlob(resolve, "image/png"))
	);
	if (!blob)
		throw new CanvasSizeError(
			"The browser could not encode an image this large. Choose a smaller size, scale or dpi.",
		);
	// Layout px are CSS px (96 per inch), so the true resolution is 96 dpi ×
	// pixel ratio: the chosen dpi for millimetre sizes, 192 dpi for a 2× pixel
	// export, which then opens at its on-screen size like a HiDPI screenshot.
	return setPngBlobDpi(blob, CSS_DPI * pixelRatio);
}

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
import { exportToSVG, formatDate } from "./svgExport.js";
/** @import { SvgExportOptions } from "./svgExport.js" */

export { exportToSVG, formatDate };

/**
 * @typedef {object} PngExportOptionsOwn
 * @property {number} [pixelRatio] Device pixels per layout px; defaults to the screen's devicePixelRatio.
 */

/** @typedef {SvgExportOptions & PngExportOptionsOwn} PngExportOptions */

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
 * Converts plot to PNG by rendering SVG on canvas with device-pixel scaling.
 * Returns data URL suitable for download or clipboard.
 * @param {Dataset[]} datasets - Array of imported datasets
 * @param {SeriesConfig[]} series - Series configurations
 * @param {XAxisConfig[]} xAxes - X-axis array
 * @param {YAxisConfig[]} yAxes - Y-axis array
 * @param {number} width - Canvas width in logical pixels
 * @param {number} height - Canvas height in logical pixels
 * @param {Theme} theme - Theme for styling
 * @param {PngExportOptions} options - SVG options plus the pixel ratio
 * @returns {Promise<string>} {Promise<string>} PNG data URL (data:image/png;...)
 * @param {Dataset[]} datasets
 * @param {SeriesConfig[]} series
 * @param {XAxisConfig[]} xAxes
 * @param {YAxisConfig[]} yAxes
 * @param {number} width
 * @param {number} height
 * @param {Theme} theme
 * @param {PngExportOptions} [options]
 */
export const exportToPNG = async (
	datasets,
	series,
	xAxes,
	yAxes,
	width,
	height,
	theme,
	options = {},
) => {
	const canvas = await renderPNGCanvas(
		datasets,
		series,
		xAxes,
		yAxes,
		width,
		height,
		theme,
		options,
	);
	return canvas.toDataURL("image/png");
};

/**
 * @param {Dataset[]} datasets
 * @param {SeriesConfig[]} series
 * @param {XAxisConfig[]} xAxes
 * @param {YAxisConfig[]} yAxes
 * @param {number} width
 * @param {number} height
 * @param {Theme} theme
 * @param {PngExportOptions} options
 */
const renderPNGCanvas = (
	datasets,
	series,
	xAxes,
	yAxes,
	width,
	height,
	theme,
	options,
) => {
	const { pixelRatio = window.devicePixelRatio || 1, ...svgOptions } = options;
	const svgString = exportToSVG(
		datasets,
		series,
		xAxes,
		yAxes,
		width,
		height,
		theme,
		svgOptions,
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
 * `loadFonts` runs after the picker (which needs the click's user activation)
 * and before drawing. Cancelling the picker is silent; a PNG beyond the
 * browser's canvas limits rejects with CanvasSizeError before it opens.
 * @param {PlotSnapshot} plot
 * @param {ImageExportRequest} request
 * @param {Theme} theme
 * @param {() => Promise<void>} [loadFonts]
 * @returns {Promise<void>}
 */
export async function exportImage(plot, request, theme, loadFonts) {
	checkCanvasLimit(request);
	const target = await chooseSaveTarget(
		`${request.fileName ?? "webgraphy-export"}.${request.format}`,
		IMAGE_FILE_TYPES[request.format],
	);
	if (!target) return;
	await loadFonts?.();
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
		{ ...options, pixelRatio },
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

/**
 * Triggers browser file download for SVG, PNG, or JSON content.
 * Handles both data URLs (already encoded) and plain text content.
 * @param {string} content - File content (data URL or text) to download
 * @param {string} fileName - Name for the downloaded file (e.g., "chart.svg")
 * @param {string} contentType - MIME type (e.g., "image/svg+xml", "application/json")
 * @returns {void} {void}
 * @param {string} content
 * @param {string} fileName
 * @param {string} contentType
 */
export const downloadFile = (content, fileName, contentType) => {
	const a = document.createElement("a");
	const isDataUrl = content.startsWith("data:");
	/** @type {string} */
	let urlToDownload;

	if (isDataUrl) {
		// Ensure the data URL has a safe MIME type to prevent XSS
		try {
			const url = new URL(content);
			if (url.protocol !== "data:") {
				throw new Error("Invalid URL protocol: expected 'data:'");
			}
			const commaIndex = url.pathname.indexOf(",");
			if (commaIndex === -1) {
				throw new Error("Invalid data URL format: missing comma");
			}
			const mediaTypeAndParams = url.pathname.slice(0, commaIndex);
			const parts = mediaTypeAndParams.split(";");
			// If no media type is specified, it defaults to text/plain;charset=US-ASCII
			const mimeType = parts[0].trim().toLowerCase() || "text/plain";

			if (!mimeType.startsWith("image/") && !mimeType.startsWith("application/")) {
				throw new Error(
					`Unsupported MIME type: ${mimeType}. Expected 'image/*' or 'application/*'`,
				);
			}
			const lowerMimeType = mimeType.toLowerCase();
			if (
				lowerMimeType.includes("svg") ||
				lowerMimeType.includes("xml") ||
				lowerMimeType.includes("html")
			) {
				throw new Error(`Unsafe MIME type detected: ${mimeType}`);
			}

			const data = url.pathname.slice(commaIndex + 1);
			const isBase64 = parts.includes("base64");

			/** @type {Uint8Array<ArrayBuffer>} */
			let arrayBuffer;
			if (isBase64) {
				// atob yields a binary string — one byte per code unit — so
				// charCodeAt is the correct way to recover the bytes.
				const byteString = atob(data);
				arrayBuffer = new Uint8Array(byteString.length);
				for (let i = 0; i < byteString.length; i++) {
					arrayBuffer[i] = byteString.charCodeAt(i);
				}
			} else {
				// decodeURIComponent has already decoded the percent-escapes as
				// UTF-8, so `data` is text, not bytes. Re-encoding it keeps that
				// intact; a charCodeAt loop would emit Latin-1 for U+0080..U+00FF
				// and truncate anything above U+00FF outright.
				// Copied into a plain ArrayBuffer because TextEncoder returns an
				// ArrayBufferLike view, which Blob does not accept.
				const encoded = new TextEncoder().encode(decodeURIComponent(data));
				arrayBuffer = new Uint8Array(encoded);
			}

			const blob = new Blob([arrayBuffer], { type: contentType || mimeType });
			urlToDownload = URL.createObjectURL(blob);
		} catch (error) {
			throw new Error("Unsafe data URL scheme detected", { cause: error });
		}
	} else {
		const file = new Blob([content], { type: contentType });
		urlToDownload = URL.createObjectURL(file);
	}

	a.href = urlToDownload;
	a.download = fileName;
	a.click();

	// Security/Memory leak prevention: automatically revoke the object URL after a short delay
	// to ensure the browser has time to start the download.
	setTimeout(() => URL.revokeObjectURL(urlToDownload), 100);
};

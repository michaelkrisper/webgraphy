/** @import { MeasureText } from "../chart/scene.js" */

/** @type {OffscreenCanvasRenderingContext2D | undefined} */
let context;

/**
 * @param {number} size
 * @param {boolean} bold
 * @param {string} family
 */
export const cssFont = (size, bold, family) =>
	`${bold ? "bold " : ""}${size}px ${family}`;

/**
 * Measures the width of texts in a font family.
 * @param {string} family
 */
export const textMeasure =
	(family) =>
	(/** @type {string} */ text, /** @type {number} */ size, bold = false) => {
		context ??= /** @type {OffscreenCanvasRenderingContext2D} */ (
			new OffscreenCanvas(1, 1).getContext("2d")
		);
		context.font = cssFont(size, bold, family);
		return context.measureText(text).width;
	};

/**
 * The text, cut with an ellipsis if there is not enough room.
 * @param {string} text
 * @param {number} room
 * @param {MeasureText} measure
 * @param {number} size
 * @param {boolean} bold
 */
export function fitText(text, room, measure, size, bold) {
	if (measure(text, size, bold) <= room) return text;
	const chars = Array.from(text);
	/** @param {number} n */
	const cut = (n) => `${chars.slice(0, n).join("").trimEnd()}…`;
	let fits = 0;
	let tooLong = chars.length;
	while (tooLong - fits > 1) {
		const mid = (fits + tooLong) >> 1;
		if (measure(cut(mid), size, bold) <= room) fits = mid;
		else tooLong = mid;
	}
	return fits > 0 ? cut(fits) : "";
}

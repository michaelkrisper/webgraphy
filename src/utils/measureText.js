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

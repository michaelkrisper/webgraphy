import { el } from "./dom.js";

/**
 * The key to a series in tooltips and tables: a piece of its line, or a dot
 * if it only has markers. The text beside it stays in the theme's colour,
 * since light series colours cannot be read on a light background.
 * @param {string} color
 * @param {string} lineStyle
 */
export function swatch(color, lineStyle) {
	const dot = lineStyle === "none";
	return el("span", {
		class: "series-swatch",
		"aria-hidden": true,
		"data-dot": dot,
		style: dot
			? { backgroundColor: color }
			: { borderTop: `2px ${lineStyle} ${color}` },
	});
}

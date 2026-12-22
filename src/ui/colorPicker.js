// Swatches plus hex and RGB fields, the colour part of the style popover.

import { COLOR_PALETTE } from "../themes.js";
import { hexToRgb, lchToRgb, rgbToHex, rgbToLch } from "../utils/colors.js";
import { el } from "./dom.js";

/**
 * @typedef {object} ColorHandlers
 * @property {(color: string) => void} pick a swatch was clicked
 * @property {(color: string) => void} edit a field holds a new, complete colour
 * @property {(color: string | null) => void} preview the pointer is on a swatch, or left it
 */

const LIGHTNESS_STEPS = [22, 38, 54, 68, 82];

/** @type {readonly (readonly ["r" | "g" | "b", string])[]} */
const CHANNELS = [
	["r", "Red"],
	["g", "Green"],
	["b", "Blue"],
];

/** @param {number} chroma @param {number} hue */
const shades = (chroma, hue) =>
	LIGHTNESS_STEPS.map((lightness) => {
		const { r, g, b } = lchToRgb(lightness, chroma, hue);
		return rgbToHex(r, g, b);
	});

/** A main colour and its shades per column. */
const COLUMNS = [
	["#000000", ...shades(0, 0)],
	...COLOR_PALETTE.map((color) => {
		const { r, g, b } = hexToRgb(color);
		const { C, h } = rgbToLch(r, g, b);
		return [color, ...shades(C, h)];
	}),
];

/** An unfinished hex value and the colour it was typed over.
 * @type {{ text: string, over: string } | null} */
let draft = null;

/**
 * @param {string} color
 * @param {string | null} hovered
 * @param {ColorHandlers} handlers
 */
export function colorPicker(color, hovered, { pick, edit, preview }) {
	const shown = hovered ?? color;
	const rgb = hexToRgb(shown);
	if (draft?.over !== color) draft = null;

	/** @param {string} swatch */
	const swatchButton = (swatch) =>
		el("button", {
			type: "button",
			class: "color-picker-palette-btn",
			"aria-label": `Color ${swatch}`,
			"aria-description":
				"Applies this color and closes the popup; hovering previews it",
			"aria-pressed": color.toLowerCase() === swatch.toLowerCase(),
			style: { backgroundColor: swatch },
			onclick: () => pick(swatch),
			onmouseenter: () => preview(swatch),
			onmouseleave: () => preview(null),
		});

	/**
	 * @param {"r" | "g" | "b"} channel
	 * @param {number} value
	 */
	const setChannel = (channel, value) => {
		const next = {
			...rgb,
			[channel]: Math.min(255, Math.max(0, value)),
		};
		edit(rgbToHex(next.r, next.g, next.b));
	};

	/** @param {readonly ["r" | "g" | "b", string]} channel */
	const channelField = ([channel, label]) =>
		el("input", {
			type: "number",
			min: 0,
			max: 255,
			class: "color-picker-input",
			"aria-label": label,
			"aria-description": `${label} channel from 0 to 255; the mouse wheel steps it by 1`,
			value: rgb[channel],
			oninput: (/** @type {Event} */ event) => {
				const field = /** @type {HTMLInputElement} */ (event.target);
				const value = Number.parseInt(field.value, 10);
				// Cleared or half-typed: keep the colour, so the field can be
				// retyped; leaving it restores the value.
				if (!Number.isNaN(value)) setChannel(channel, value);
			},
			onblur: (/** @type {Event} */ event) => {
				const field = /** @type {HTMLInputElement} */ (event.target);
				field.value = String(rgb[channel]);
			},
			onwheel: (/** @type {WheelEvent} */ event) => {
				event.preventDefault();
				setChannel(channel, rgb[channel] + (event.deltaY < 0 ? 1 : -1));
			},
		});

	return el(
		"div",
		{ class: "color-picker-panel" },
		el(
			"div",
			{ class: "color-picker-grid-vertical" },
			COLUMNS.map(([main, ...rest]) => [
				swatchButton(main),
				el("div", { class: "color-picker-grid-spacer" }),
				rest.map(swatchButton),
			]),
		),
		el(
			"div",
			{ class: "color-picker-inputs" },
			el(
				"div",
				{ class: "color-picker-input-group" },
				el("input", {
					type: "text",
					spellcheck: "false",
					class: "color-picker-input",
					"aria-label": "Hex color value",
					"aria-description": "Six hex digits after #, applied once complete",
					value: hovered ?? draft?.text ?? color,
					oninput: (/** @type {Event} */ event) => {
						const field = /** @type {HTMLInputElement} */ (event.target);
						draft = { text: field.value, over: color };
						if (/^#[0-9a-f]{6}$/i.test(field.value)) edit(field.value.toLowerCase());
					},
				}),
			),
			el(
				"div",
				{ class: "color-picker-input-group" },
				el("span", { class: "color-picker-label" }, "RGB"),
				el("div", { class: "color-picker-rgb-inputs" }, CHANNELS.map(channelField)),
			),
		),
	);
}

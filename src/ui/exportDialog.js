// Size, legend, title, theme and background of an SVG or PNG export.

import {
	effectiveUnit,
	loadExportOptions,
	MAX_DPI,
	MIN_DPI,
	PNG_SCALES,
	resolveExportSize,
	SIZE_PRESETS,
	saveExportOptions,
	validateExportOptions,
} from "../services/exportOptions.js";
import { button, openDialog, primaryButton } from "./dialog.js";
import { el } from "./dom.js";
import "./exportDialog.css";

/** @import { ImageExportOptions } from "../services/exportOptions.js" */
/** @typedef {{ width: number, height: number }} Size */

const LEGEND_POSITIONS = [
	["auto", "Auto"],
	["top-right", "Top right"],
	["top-left", "Top left"],
	["bottom-right", "Bottom right"],
	["bottom-left", "Bottom left"],
	["outside-right", "Outside right"],
];

/**
 * @param {ImageExportOptions} options
 * @param {Size} view
 */
function outputSummary(options, view) {
	const size = resolveExportSize(options, view);
	if (options.format === "svg") {
		return size.physical
			? `${size.physical.widthMm} × ${size.physical.heightMm} mm, vector`
			: `${size.width} × ${size.height} px, vector`;
	}
	const px = `${size.pixelWidth} × ${size.pixelHeight} px`;
	return size.physical ? `${px} at ${options.dpi} dpi` : px;
}

/**
 * @param {Size} viewSize on-screen plot size, used by the "Current view" preset
 * @param {(options: ImageExportOptions) => void} onExport
 */
export function openExportDialog(viewSize, onExport) {
	let options = loadExportOptions();

	/** @param {Partial<ImageExportOptions>} change */
	const set = (change) => {
		options = { ...options, ...change };
		dialog.refresh();
	};

	/**
	 * A handler that stores what the field holds.
	 * @param {keyof ImageExportOptions} key
	 * @param {(field: HTMLInputElement) => unknown} [read]
	 */
	const setter =
		(key, read = (field) => field.value) =>
		(/** @type {Event} */ event) =>
			set({
				[key]: read(/** @type {HTMLInputElement} */ (event.currentTarget)),
			});

	/**
	 * @param {"format" | "theme"} key
	 * @param {string} label
	 * @param {readonly (readonly [value: string, label: string, description: string])[]} choices
	 */
	const radios = (key, label, choices) => [
		el("span", { class: "xid-label", id: `export-${key}` }, label),
		el(
			"div",
			{
				class: "xid-row",
				role: "radiogroup",
				"aria-labelledby": `export-${key}`,
			},
			choices.map(([value, text, description]) =>
				el(
					"label",
					{ class: "xid-radio" },
					el("input", {
						type: "radio",
						name: `export-${key}`,
						"aria-description": description,
						value,
						checked: options[key] === value,
						autofocus: key === "format" && options.format === value,
						onchange: setter(key),
					}),
					text,
				),
			),
		),
	];

	/**
	 * @param {"customWidth" | "customHeight" | "dpi"} key
	 * @param {import("./dom.js").Props} props
	 */
	const number = (key, props) =>
		el("input", {
			type: "number",
			class: "calc-input xid-number",
			min: 1,
			value: Number.isFinite(options[key]) ? options[key] : "",
			oninput: setter(key, (field) => field.valueAsNumber),
			...props,
		});

	/**
	 * @param {"legend" | "transparent"} key
	 * @param {string} text
	 * @param {string} label
	 * @param {string} description
	 */
	const check = (key, text, label, description) =>
		el(
			"label",
			{ class: "xid-check" },
			el("input", {
				type: "checkbox",
				"aria-label": label,
				"aria-description": description,
				checked: options[key],
				onchange: setter(key, (field) => field.checked),
			}),
			text,
		);

	const customSize = () => [
		el("span", { class: "xid-label" }, "Width × height"),
		el(
			"div",
			{ class: "xid-row" },
			number("customWidth", {
				"aria-label": "Width",
				"aria-description": "Custom width of the image, in the unit beside it",
			}),
			el("span", { "aria-hidden": true }, "×"),
			number("customHeight", {
				"aria-label": "Height",
				"aria-description": "Custom height of the image, in the unit beside it",
			}),
			el(
				"select",
				{
					class: "calc-input xid-unit",
					"aria-label": "Unit",
					"aria-description": "Pixels, or millimetres for print sizes",
					value: options.customUnit,
					onchange: setter("customUnit"),
				},
				["px", "mm"].map((unit) => el("option", { value: unit }, unit)),
			),
		),
	];

	const resolution = () => [
		el("label", { class: "xid-label", for: "export-dpi" }, "Resolution"),
		el(
			"div",
			{ class: "xid-row" },
			number("dpi", {
				id: "export-dpi",
				"aria-description": `Dots per inch for the millimetre size, ${MIN_DPI} to ${MAX_DPI}`,
				min: MIN_DPI,
				max: MAX_DPI,
			}),
			el("span", null, "dpi"),
		),
	];

	const scale = () => [
		el("label", { class: "xid-label", for: "export-scale" }, "Scale"),
		el(
			"select",
			{
				id: "export-scale",
				class: "calc-input",
				"aria-description":
					"Pixel multiplier of the export size, e.g. 2× for high-density screens",
				value: options.scale,
				onchange: setter("scale", (field) => Number(field.value)),
			},
			PNG_SCALES.map((factor) => el("option", { value: factor }, `${factor}×`)),
		),
	];

	const dialog = openDialog(() => {
		const error = validateExportOptions(options, viewSize);
		const unit = effectiveUnit(options);
		const isPng = options.format === "png";
		const form = el(
			"form",
			{
				id: "export-form",
				class: "xid-grid",
				novalidate: true,
				onsubmit: (/** @type {Event} */ event) => {
					event.preventDefault();
					if (validateExportOptions(options, viewSize)) return;
					saveExportOptions(options);
					dialog.close();
					onExport(options);
				},
			},
			radios("format", "Format", [
				["svg", "SVG (vector)", "Scalable image, sharp at any size"],
				["png", "PNG (pixel)", "Pixel image at a chosen scale or print resolution"],
			]),
			el("label", { class: "xid-label", for: "export-size" }, "Size"),
			el(
				"select",
				{
					id: "export-size",
					class: "calc-input",
					"aria-description":
						"Preset output size, or Custom for your own width and height",
					value: options.preset,
					onchange: setter("preset"),
				},
				SIZE_PRESETS.map(({ id, label }) =>
					el(
						"option",
						{ value: id },
						id === "view"
							? `${label} (${viewSize.width} × ${viewSize.height} px)`
							: label,
					),
				),
			),
			options.preset === "custom" && customSize(),
			isPng && (unit === "mm" ? resolution() : scale()),
			el("span", { class: "xid-label" }, "Output"),
			el(
				"output",
				{ class: "xid-output", "aria-live": "polite" },
				error
					? el("span", { class: "xid-error", role: "alert" }, error)
					: outputSummary(options, viewSize),
			),
			el("span", { class: "xid-label" }, "Legend"),
			el(
				"div",
				{ class: "xid-row" },
				check(
					"legend",
					"Include",
					"Include legend",
					"Draws the series legend into the image",
				),
				el(
					"select",
					{
						class: "calc-input",
						"aria-label": "Legend position",
						"aria-description": "Where the legend is placed in the image",
						value: options.legendPosition,
						disabled: !options.legend,
						onchange: setter("legendPosition"),
					},
					LEGEND_POSITIONS.map(([value, label]) => el("option", { value }, label)),
				),
			),
			el("label", { class: "xid-label", for: "export-title" }, "Title"),
			el("input", {
				id: "export-title",
				type: "text",
				class: "calc-input",
				"aria-description": "Heading drawn above the chart; leave empty for none",
				placeholder: "None",
				maxlength: 500,
				value: options.title,
				oninput: setter("title"),
			}),
			radios("theme", "Theme", [
				["light", "Light", "Light colors, whatever theme the app shows"],
				["current", "Current theme", "The colors the app shows now"],
			]),
			el("span", { class: "xid-label" }, "Background"),
			check(
				"transparent",
				"Transparent",
				"Transparent background",
				"Leaves the background empty instead of filling it with the theme color",
			),
		);
		return {
			title: "Export Image",
			class: "xid-dialog",
			body: form,
			footer: [
				button("Cancel", "Closes the dialog without exporting", () =>
					dialog.close(),
				),
				primaryButton(
					"Export",
					"Downloads the image; these options are kept for next time",
					undefined,
					{ type: "submit", form: "export-form", disabled: !!error },
				),
			],
		};
	});
}

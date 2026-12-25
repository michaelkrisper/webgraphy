// How to read a file: delimiter, header row, column types, X axis. Everything
// is detected up front and shown with a preview, so most imports are one click.

import {
	Check,
	ChevronDown,
	Clock,
	EyeOff,
	Hash,
	Tag,
} from "../icons/iconData.js";
import {
	detectDecimalPoint,
	detectDelimiter,
} from "../utils/import/detectors.js";
import { detectHeaderRow } from "../utils/import/headerRow.js";
import {
	contentRecords,
	generateColumnConfigs,
	generatePreviewData,
	getPreferredXAxisColumn,
} from "../utils/import/preview.js";
import { button, openDialog, primaryButton } from "./dialog.js";
import { el, own } from "./dom.js";
import { icon } from "./icon.js";
import { notifyFailure } from "./imports.js";
import { OPENS_POPOVER, toggleMenu } from "./popover.js";
import { memo } from "./view.js";

/** @import { ParsedDataset } from "../services/persistence.js" */
/** @import { ColumnConfig, ColumnType } from "../types/import.js" */
/** @import { PreviewData } from "../utils/import/preview.js" */
/** @import { Child, Props } from "./dom.js" */
/** @import { Source } from "./imports.js" */

/** @type {readonly { type: ColumnType, icon: import("../icons/iconData.js").IconData, label: string, description: string }[]} */
const TYPES = [
	{
		type: "numeric",
		icon: Hash,
		label: "Numeric",
		description: "Imports the values as numbers",
	},
	{
		type: "date",
		icon: Clock,
		label: "Date/Time",
		description: "Reads the values as dates and times",
	},
	{
		type: "categorical",
		icon: Tag,
		label: "Categorical",
		description: "Imports text values as categories",
	},
	{
		type: "ignore",
		icon: EyeOff,
		label: "Ignore",
		description: "Leaves the column out of the import",
	},
];

const HINT = "Click a column header to use it as the X axis.";

/** @param {Event} event */
const valueOf = (event) =>
	/** @type {HTMLInputElement} */ (event.currentTarget).value;

/**
 * @param {string} id
 * @param {string} label
 * @param {string} size
 * @param {Child} control
 */
const field = (id, label, size, control) =>
	el(
		"div",
		{ key: id, class: `isd-field-group-${size}` },
		el("label", { for: id, class: "isd-field-label" }, label),
		control,
	);

/**
 * @param {string} id
 * @param {string} label
 * @param {readonly (readonly [value: string, label: string])[]} options
 * @param {string} value
 * @param {Props} props
 */
const choice = (id, label, options, value, props) =>
	field(
		id,
		label,
		"md",
		el(
			"select",
			{ id, class: "isd-select", value, ...props },
			options.map(([option, text]) => el("option", { value: option }, text)),
		),
	);

/**
 * Resolves once the dialog is closed, imported or not.
 * @param {Source} source
 * @param {(name: string, datasets: ParsedDataset[]) => void} add
 * @returns {Promise<void>}
 */
export function openImportDialog(source, add) {
	const { type } = source;
	let { preview, previewTruncated, previewTail } = source;
	let sheet = source.selectedSheet;
	let delimiter = "";
	let decimalPoint = "";
	let commentChar = "#";
	/** @type {number | null} null: the detected one */
	let chosenStartRow = null;
	/** What the user set, by column. @type {Record<number, Partial<ColumnConfig>>} */
	let overrides = {};
	/** @type {string | null} null: the detected one */
	let chosenXAxis = null;
	/** @type {string[]} */
	let splitBy = [];
	let importing = false;
	/** @type {string | null} the sheet being loaded */
	let loadingSheet = null;

	const reset = () => {
		delimiter = source.defaultDelimiter ?? detectDelimiter(preview, type);
		decimalPoint = detectDecimalPoint(preview, delimiter);
		chosenStartRow = null;
		overrides = {};
		chosenXAxis = null;
		splitBy = [];
	};
	reset();

	const detectStartRow = memo(
		(
			/** @type {string} */ text,
			/** @type {string} */ separator,
			/** @type {string} */ comment,
			/** @type {string} */ point,
		) =>
			type === "json"
				? 1
				: detectHeaderRow(
						contentRecords(text, separator, comment),
						separator,
						point,
					),
	);
	const readPreview = memo(generatePreviewData);
	const configure = memo(generateColumnConfigs);

	/** What the current settings make of the file. */
	const reading = () => {
		// Spreadsheets have no comment lines; "#" there is a name or "#N/A".
		const comment = type === "excel" ? "" : commentChar;
		const startRow =
			chosenStartRow ?? detectStartRow(preview, delimiter, comment, decimalPoint);
		const data = readPreview(
			preview,
			type,
			delimiter,
			startRow,
			comment,
			previewTruncated,
			previewTail,
		);
		const columns = configure(data, overrides, decimalPoint);
		const xAxis = getPreferredXAxisColumn(columns, chosenXAxis, data);
		return { comment, startRow, data, columns, xAxis };
	};

	async function runImport() {
		if (importing || loadingSheet !== null) return;
		importing = true;
		dialog.refresh();
		const { comment, startRow, columns, xAxis } = reading();
		const isCategory = (/** @type {string} */ name) =>
			columns.some((c) => c.name === name && c.type === "categorical");
		try {
			const datasets = await source.parse(
				{
					delimiter,
					decimalPoint,
					startRow,
					commentChar: comment,
					columnConfigs: columns,
					xAxisColumn: xAxis,
					splitByColumns: splitBy.filter(isCategory),
				},
				sheet,
			);
			if (datasets.length === 0) throw new Error("no data found");
			add(source.name, datasets);
			dialog.close();
		} catch (error) {
			// The dialog stays open so the settings can be adjusted and retried.
			notifyFailure(`Could not import "${source.name}"`, error);
			importing = false;
			dialog.refresh();
		}
	}

	/** @param {string} name */
	async function changeSheet(name) {
		loadingSheet = name;
		dialog.refresh();
		try {
			const next = await source.previewSheet?.(name);
			// Meanwhile another one may have been chosen.
			if (loadingSheet !== name) return;
			if (next) {
				({ preview, previewTruncated, previewTail } = next);
				sheet = name;
				reset();
			}
		} catch (error) {
			if (loadingSheet !== name) return;
			notifyFailure(`Could not load sheet "${name}" of "${source.name}"`, error);
		}
		loadingSheet = null;
		dialog.refresh();
	}

	/** @param {number} startRow */
	const fields = (startRow) => [
		source.sheets &&
			source.sheets.length > 1 &&
			choice(
				"import-sheet",
				"Sheet:",
				source.sheets.map((name) => [name, name]),
				loadingSheet ?? sheet ?? "",
				{
					"aria-description": "Workbook sheet to import; the preview follows it",
					onchange: (/** @type {Event} */ e) => void changeSheet(valueOf(e)),
				},
			),
		type === "csv" &&
			choice(
				"import-delimiter",
				"Delimiter:",
				[
					[",", "Comma (,)"],
					[";", "Semicolon (;)"],
					["\t", "Tab"],
					["|", "Pipe (|)"],
				],
				delimiter,
				{
					"aria-description":
						"Character between the values of a row; changing it re-detects the decimal point",
					onchange: (/** @type {Event} */ e) => {
						delimiter = valueOf(e);
						decimalPoint = detectDecimalPoint(preview, delimiter);
						dialog.refresh();
					},
				},
			),
		type !== "excel" &&
			choice(
				"import-decimal",
				"Decimal Point:",
				[
					[".", "Dot (.)"],
					[",", "Comma (,)"],
				],
				decimalPoint,
				{
					"aria-description": "Character before the fractional digits of numbers",
					onchange: (/** @type {Event} */ e) => {
						decimalPoint = valueOf(e);
						dialog.refresh();
					},
				},
			),
		type !== "json" &&
			field(
				"import-start-row",
				"Header Row:",
				"sm",
				el("input", {
					id: "import-start-row",
					type: "number",
					min: 1,
					class: "isd-input",
					title:
						"Row with the column names, found automatically; rows above it are skipped",
					value: startRow,
					oninput: (/** @type {Event} */ e) => {
						const row = Number.parseInt(valueOf(e), 10);
						// Cleared or half-typed: keep the row, so the field can be
						// retyped; leaving it restores the value.
						if (Number.isNaN(row)) return;
						chosenStartRow = Math.max(1, row);
						dialog.refresh();
					},
					onblur: () => dialog.refresh(),
				}),
			),
		type === "csv" &&
			field(
				"import-comment-char",
				"Comment:",
				"sm",
				el("input", {
					id: "import-comment-char",
					type: "text",
					maxlength: 1,
					class: "isd-input",
					placeholder: "#",
					"aria-description": "Lines starting with this character are skipped",
					value: commentChar,
					oninput: (/** @type {Event} */ e) => {
						commentChar = valueOf(e);
						dialog.refresh();
					},
				}),
			),
		el("p", { class: "isd-hint" }, HINT),
	];

	/**
	 * @param {number} index
	 * @param {Partial<ColumnConfig>} change
	 */
	const setColumn = (index, change) => {
		overrides = { ...overrides, [index]: { ...overrides[index], ...change } };
		dialog.refresh();
	};

	/**
	 * @param {ColumnConfig} column
	 * @param {number} index
	 * @param {boolean} isXAxis
	 */
	const columnHeader = (
		{ name, type: columnType, dateFormat },
		index,
		isXAxis,
	) => {
		const kind = TYPES.find((t) => t.type === columnType) ?? TYPES[0];
		return el(
			"th",
			{ class: `isd-col-header${isXAxis ? " isd-col-header--xaxis" : ""}` },
			el(
				"button",
				{
					type: "button",
					class: `isd-col-name-btn${isXAxis ? " isd-col-name-btn--xaxis" : ""}`,
					title: isXAxis ? `${name} (X axis)` : `Click to use ${name} as the X axis`,
					"aria-pressed": isXAxis,
					"aria-description": isXAxis
						? "Used as the X axis of the imported data"
						: "Uses this column as the X axis",
					onclick: () => {
						chosenXAxis = name;
						dialog.refresh();
					},
				},
				name,
			),
			el(
				"button",
				{
					type: "button",
					class: "isd-type-btn-trigger",
					title: `Type: ${kind.label}`,
					...OPENS_POPOVER,
					"aria-description": `Type of column ${name}. Opens the column types`,
					onclick: (/** @type {MouseEvent} */ e) =>
						toggleMenu(
							e,
							`Type of ${name}`,
							TYPES.map((t) => ({
								icon: icon(t.icon, 14),
								label: t.label,
								description: t.description,
								active: t.type === columnType,
								run: () => setColumn(index, { type: t.type }),
							})),
						),
				},
				icon(kind.icon, 12),
				el("span", { class: "isd-type-btn-label" }, kind.label),
				icon(ChevronDown, 12, { class: "isd-type-btn-chevron" }),
			),
			columnType === "date" &&
				el("input", {
					type: "text",
					class: "isd-date-input",
					placeholder: "YYYY-MM-DD",
					maxlength: 50,
					"aria-label": `Column ${index + 1} date format`,
					"aria-description":
						"Pattern of the date values, e.g. YYYY-MM-DD; detected from the data",
					value: dateFormat ?? "",
					oninput: (/** @type {Event} */ e) =>
						setColumn(index, { dateFormat: valueOf(e) }),
				}),
			columnType === "categorical" &&
				el(
					"label",
					{
						class: "isd-split-by",
						title: "Split file into one dataset per distinct value of this column",
					},
					el("input", {
						type: "checkbox",
						"aria-description":
							"Imports one dataset per distinct value of this column",
						checked: splitBy.includes(name),
						onchange: () => {
							splitBy = splitBy.includes(name)
								? splitBy.filter((n) => n !== name)
								: [...splitBy, name];
							dialog.refresh();
						},
					}),
					el("span", null, "Split by category"),
				),
		);
	};

	// The largest part by far, so it is only built anew when it changes.
	const rows = memo(
		(
			/** @type {PreviewData} */ data,
			/** @type {ColumnConfig[]} */ columns,
			/** @type {string} */ xAxis,
		) =>
			own(previewRows(data, columns, xAxis, type === "json", previewTruncated)),
	);

	const { promise, resolve } = /** @type {PromiseWithResolvers<void>} */ (
		Promise.withResolvers()
	);
	const dialog = openDialog(() => {
		const { startRow, data, columns, xAxis } = reading();
		return {
			title: source.name,
			description: HINT,
			class: "isd-dialog",
			busy: importing,
			body: el(
				"div",
				{ class: "isd-body" },
				el(
					"div",
					{ class: "isd-general-fields" },
					el("div", { class: "isd-fields-main" }, fields(startRow)),
				),
				data.skippedLines.length > 0 &&
					el(
						"div",
						{ class: "isd-skipped-lines" },
						data.skippedLines.map((line, i) =>
							el(
								"div",
								{ class: "isd-skipped-line" },
								el("span", { class: "isd-skipped-line-num" }, i + 1),
								el("span", { class: "isd-skipped-line-text" }, line),
							),
						),
					),
				el(
					"div",
					{ class: "isd-table-wrap" },
					el(
						"div",
						{ class: "isd-table-scroll" },
						el(
							"table",
							{ class: "isd-table" },
							el(
								"thead",
								null,
								el(
									"tr",
									null,
									el("th", { class: "isd-col-header isd-rownum-col" }, "#"),
									columns.map((column, i) =>
										columnHeader(column, i, column.name === xAxis),
									),
								),
							),
							rows(data, columns, xAxis),
						),
					),
				),
			),
			footer: [
				button(
					"Cancel",
					"Closes the dialog without importing the file",
					() => dialog.close(),
					{ disabled: importing },
				),
				primaryButton(
					importing
						? [el("span", { class: "calc-spinner" }), "Importing…"]
						: [icon(Check, 16), "Import Data"],
					"Imports the file with these settings as a new data source",
					() => void runImport(),
					{
						disabled: importing || loadingSheet !== null,
						"aria-busy": importing || loadingSheet !== null,
					},
				),
			],
		};
	}, resolve);
	return promise;
}

/**
 * @param {PreviewData} data
 * @param {readonly ColumnConfig[]} columns
 * @param {string} xAxis
 * @param {boolean} byName rows are records, not lists of cells
 * @param {boolean} truncated
 */
function previewRows(data, columns, xAxis, byName, truncated) {
	const { rows, gapStart, totalRows, headers } = data;
	const cellClasses = columns.map(
		({ name, type }) =>
			`isd-td${name === xAxis ? " isd-td--xaxis" : ""}${type === "ignore" ? " isd-td--ignored" : ""}`,
	);
	return el(
		"tbody",
		null,
		rows.map((row, r) => {
			const inTail = gapStart !== null && r >= gapStart;
			const firstOfTail = r === gapStart;
			return el(
				"tr",
				{
					class: `isd-data-row-${r % 2 === 0 ? "even" : "odd"}${firstOfTail ? " isd-row--gap-first-tail" : ""}`,
				},
				el(
					"td",
					{
						class: "isd-td isd-rownum-cell",
						"data-gap-label": firstOfTail
							? `${totalRows - rows.length} more rows`
							: undefined,
					},
					inTail ? totalRows - (rows.length - r) + 1 : r + 1,
				),
				columns.map((_, c) =>
					el(
						"td",
						{ class: cellClasses[c] },
						byName
							? /** @type {Record<string, string>} */ (row)[headers[c]]
							: /** @type {string[]} */ (row)[c],
					),
				),
			);
		}),
		truncated &&
			el(
				"tr",
				null,
				el(
					"td",
					{ class: "isd-td isd-td--note", colspan: columns.length + 1 },
					`Preview shows the first ${rows.length} rows; the whole file will be imported.`,
				),
			),
	);
}

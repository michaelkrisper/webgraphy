// The imported datasets with their columns; a click on a column plots it.

import {
	Calculator,
	Download,
	FlaskConical,
	Pencil,
	SquareFunction,
	Trash2,
} from "../icons/iconData.js";
import { graphStore } from "../store/graphStore.js";
import { notify } from "../store/notificationStore.js";
import {
	deleteWithUndo,
	removeSeriesWithUndo,
	UNDO_HINT,
} from "../store/undoToast.js";
import { DEFAULT_X_AXIS_ID } from "../utils/axisId.js";
import { getColumnIndex } from "../utils/columns.js";
import { buildSeriesConfig, pickYAxisIdForColumn } from "../utils/series.js";
import { el, part } from "./dom.js";
import { icon, iconButton } from "./icon.js";
import { once } from "./once.js";
import { OPENS_POPOVER, toggleMenu } from "./popover.js";
import { section } from "./section.js";
import { flush, view, watch } from "./view.js";

/** @import { Dataset, SeriesConfig } from "../services/persistence.js" */

const X_AXIS_COUNT = 9;

let open = true;
/** The column whose name is being edited.
 * @type {{ datasetId: string, column: string, text: string } | null} */
let renaming = null;

/** @param {Dataset} dataset */
const xAxisIdOf = (dataset) => dataset.xAxisId || DEFAULT_X_AXIS_ID;
/** @param {Dataset} dataset */
const xAxisNumber = (dataset) => Number(xAxisIdOf(dataset).split("-")[1]) || 1;

/** @type {(dataset: Dataset, edited?: { name: string, formula: string }) => Promise<void>} */
const editFormula = once(async (dataset, edited) => {
	const { openFormulaDialog } = await import("./formulaDialog.js");
	openFormulaDialog(dataset, edited);
});

/** @param {Dataset} dataset */
async function exportDataset(dataset) {
	const { exportDatasetCsv } = await import("../services/csvExport.js");
	await exportDatasetCsv(dataset);
}

/** Demo data is added, never swapped in, so it asks before mixing into the
 * user's own datasets. */
const loadDemo = once(async () => {
	const { datasets, loadDemoData } = graphStore.getState();
	if (datasets.length === 0) {
		await loadDemoData();
		return;
	}
	const { askConfirm } = await import("./dialog.js");
	const confirmed = await askConfirm({
		title: "Load demo data?",
		message:
			"Your current data stays loaded. The demo dataset and its series are added alongside it.",
		confirmLabel: "Add alongside",
		confirmDescription: "Adds the demo dataset and its series next to your data",
	});
	if (!confirmed) return;
	await loadDemoData();
	notify({ kind: "success", message: "Demo data added" });
});

/** @param {Dataset} dataset @param {string} column */
function plotColumn(dataset, column) {
	const { datasets, series, yAxes, addSeries } = graphStore.getState();
	const data = dataset.data[getColumnIndex(dataset, column)];
	const categorical = !!data?.categoryLabels;
	addSeries(
		buildSeriesConfig(column, dataset.id, series.length, categorical, {
			yAxisId: pickYAxisIdForColumn(datasets, series, yAxes, {
				bounds: data?.bounds,
				categorical,
			}),
			pointCount: dataset.rowCount,
		}),
	);
}

/** @param {string} datasetId @param {string} column */
function startRenaming(datasetId, column) {
	renaming = { datasetId, column, text: column };
	refresh();
	flush();
	const field = /** @type {HTMLInputElement | null} */ (
		node.querySelector(".col-chip-name")
	);
	field?.select();
}

/** Taking the field off the page can fire its blur event as well, which must
 * not save a cancelled name: `renaming` is cleared before that.
 * @param {boolean} save */
function endRenaming(save) {
	if (!renaming) return;
	const { datasetId, column, text } = renaming;
	renaming = null;
	if (save) graphStore.getState().renameColumn(datasetId, column, text);
	refresh();
}

/** @param {Dataset} dataset */
function datasetHeader(dataset) {
	const { name } = dataset;
	return el(
		"div",
		{ class: "ds-title-row" },
		el("span", { class: "ds-name", title: name }, name),
		iconButton(
			icon(Calculator, 16),
			"Add Calculated Column",
			`Opens the formula editor for a new column computed from ${name}`,
			() => editFormula(dataset),
			{ class: "ds-btn" },
		),
		iconButton(
			icon(Download, 16),
			"Export Dataset as CSV",
			"Saves all rows as a CSV file, calculated columns included",
			() => exportDataset(dataset),
			{ class: "ds-btn", "aria-label": `Export ${name} as CSV` },
		),
		iconButton(
			icon(Trash2, 16),
			"Delete Dataset",
			`Removes ${name} and its series. ${UNDO_HINT}`,
			() =>
				deleteWithUndo(name, () => graphStore.getState().removeDataset(dataset.id)),
			{ class: "ds-btn ds-btn--danger" },
		),
	);
}

/** @param {Dataset} dataset */
function xAxisControls(dataset) {
	const { datasets, xAxes, updateDataset, setAxisScale } = graphStore.getState();
	const { id, name } = dataset;
	const number = xAxisNumber(dataset);
	const axis = xAxes.find((a) => a.id === xAxisIdOf(dataset));
	const log = axis?.scale === "log";
	// Dates and categories have no logarithm.
	const logImpossible = !axis || (axis.xMode !== "numeric" && !log);
	const chooseAxis = (/** @type {MouseEvent} */ event) =>
		toggleMenu(
			event,
			"X axis",
			Array.from({ length: X_AXIS_COUNT }, (_, i) => i + 1).map((n) => ({
				icon: el("b", null, `X${n}`),
				label: `X axis ${n}`,
				description: `Plots the dataset against X axis ${n}`,
				active: n === number,
				run: () => updateDataset(id, { xAxisId: `axis-${n}` }),
			})),
		);
	let logTitle = "Linear X Scale (click for logarithmic)";
	if (logImpossible) logTitle = "Logarithmic scale needs a numeric X column";
	else if (log) logTitle = "Logarithmic X Scale (click for linear)";

	return el(
		"div",
		{ class: "ds-x" },
		datasets.length > 1 &&
			el(
				"button",
				{
					type: "button",
					class: "ds-x-axis",
					title: "Select X axis (1-9)",
					"aria-label": "Select X axis",
					"aria-description": `${name} uses X axis ${number}. Opens X axes 1 to 9; datasets on one X axis share its range`,
					...OPENS_POPOVER,
					onclick: chooseAxis,
				},
				`X${number}`,
			),
		el(
			"select",
			{
				class: "ds-x-column",
				title: "X axis",
				"aria-label": `X axis column for ${name}`,
				"aria-description":
					"Column that gives the X values for all of this dataset's series",
				value: dataset.xAxisColumn,
				onchange: (/** @type {Event} */ event) => {
					const field = /** @type {HTMLSelectElement} */ (event.target);
					updateDataset(id, { xAxisColumn: field.value });
				},
			},
			dataset.columns.map((column) => el("option", { value: column }, column)),
		),
		el(
			"button",
			{
				type: "button",
				class: "ds-x-log",
				disabled: logImpossible,
				title: logTitle,
				"aria-label": "Logarithmic X Scale",
				"aria-pressed": log,
				"aria-description": logImpossible
					? "Needs a numeric X column"
					: "Switches this dataset's X axis between a linear and a logarithmic scale",
				onclick: () => axis && setAxisScale("x", axis.id, log ? "linear" : "log"),
			},
			"log",
		),
	);
}

/** @param {Dataset} dataset @param {string} column */
const isRenaming = ({ id }, column) =>
	renaming?.datasetId === id && renaming.column === column;

/** @param {string} column */
const nameField = (column) =>
	el("input", {
		class: "col-chip-name",
		"aria-label": `New name for ${column}`,
		"aria-description": "Saved when you leave the field",
		value: renaming?.text,
		oninput: (/** @type {Event} */ event) => {
			const field = /** @type {HTMLInputElement} */ (event.target);
			if (renaming) renaming.text = field.value;
		},
		onblur: () => endRenaming(true),
		onkeydown: (/** @type {KeyboardEvent} */ event) => {
			if (event.key === "Enter") endRenaming(true);
			else if (event.key === "Escape") endRenaming(false);
		},
	});

/**
 * @param {Dataset} dataset
 * @param {string} column
 * @param {string | undefined} formula
 * @param {readonly SeriesConfig[]} plotted the series showing the column
 */
function columnChip(dataset, column, formula, plotted) {
	const [first] = plotted;
	const calculated = formula !== undefined;
	const chipClass = first ? "col-chip col-chip--plotted" : "col-chip";
	if (isRenaming(dataset, column))
		return el("div", { class: chipClass }, nameField(column));
	const effect = first
		? "Plotted; removes its series from the chart"
		: "Adds the column to the chart as a series";
	const title = [
		column,
		calculated && `Formula: ${formula}`,
		first ? "Plotted: click to remove" : "Click to plot",
	];
	return el(
		"div",
		{ class: chipClass },
		el(
			"button",
			{
				type: "button",
				class: "col-chip-btn",
				title: title.filter(Boolean).join("\n"),
				"aria-pressed": !!first,
				"aria-description": calculated
					? `Calculated Column: ${formula}. ${effect}`
					: effect,
				onclick: () => {
					if (first)
						removeSeriesWithUndo(
							column,
							plotted.map((s) => s.id),
						);
					else plotColumn(dataset, column);
				},
			},
			first &&
				el("span", {
					class: "col-chip-swatch",
					"aria-hidden": true,
					style: {
						backgroundColor:
							first.lineStyle === "none" ? first.pointColor : first.lineColor,
					},
				}),
			el("span", { class: "col-chip-label" }, calculated ? `ƒ ${column}` : column),
		),
		el(
			"div",
			{ class: "col-chip-actions" },
			iconButton(
				icon(Pencil, 10),
				"Rename column",
				`Edits the name of ${column} in place`,
				() => startRenaming(dataset.id, column),
			),
			calculated && [
				iconButton(
					icon(SquareFunction, 10),
					`Edit formula: ${formula}`,
					`Opens ${column} in the Calculated Column editor: ${formula}`,
					() => editFormula(dataset, { name: column, formula }),
					{ "aria-label": "Edit formula", class: "col-chip-edit" },
				),
				iconButton(
					icon(Trash2, 10),
					"Delete calculated column",
					`Removes ${column}. ${UNDO_HINT}`,
					() =>
						deleteWithUndo(column, () =>
							graphStore.getState().removeCalculatedColumn(dataset.id, column),
						),
					{ class: "col-chip-delete" },
				),
			],
		),
	);
}

/** @param {Dataset} dataset */
function datasetCard(dataset) {
	const { datasets, series, xAxes } = graphStore.getState();
	const plotted = Map.groupBy(
		series.filter((s) => s.sourceId === dataset.id),
		(s) => s.yColumn,
	);
	const axis = xAxes.find((a) => a.id === xAxisIdOf(dataset));
	return el(
		"div",
		{ key: dataset.id, class: "ds-card" },
		part("header", [dataset, datasets.length > 1, axis?.scale, axis?.xMode], () =>
			el(
				"div",
				{ class: "ds-header" },
				datasetHeader(dataset),
				el(
					"div",
					{ class: "ds-meta-row" },
					el(
						"span",
						{ class: "sb-dataset-meta" },
						`${dataset.rowCount.toLocaleString()} rows`,
					),
					xAxisControls(dataset),
				),
			),
		),
		el(
			"div",
			{ class: "col-chip-grid" },
			dataset.columns.map((column, i) => {
				if (column === dataset.xAxisColumn) return null;
				const shown = plotted.get(column) ?? [];
				return part(column, [dataset, isRenaming(dataset, column), ...shown], () =>
					columnChip(dataset, column, dataset.data[i]?.formula, shown),
				);
			}),
		),
	);
}

const demoButton = () =>
	el(
		"button",
		{
			type: "button",
			class: "sb-footer-btn",
			title: "Load Demo Data",
			"aria-description":
				graphStore.getState().datasets.length > 0
					? "Adds a sample dataset with its series alongside your data, after asking"
					: "Loads a sample dataset with series to explore",
			onclick: loadDemo,
		},
		icon(FlaskConical, 14),
		"Demo data",
	);

const { node, refresh } = view(() =>
	section(
		{
			title: "Data Sources",
			description: "Shows or hides the imported datasets and their columns",
			open,
			onToggle: () => {
				open = !open;
				refresh();
			},
			action: demoButton(),
		},
		() => {
			const { datasets } = graphStore.getState();
			return el(
				"div",
				{ class: "ds-list" },
				datasets.length === 0 &&
					el(
						"p",
						{ class: "sb-empty" },
						"Add data sources by importing a file or dropping one anywhere",
					),
				datasets.map(datasetCard),
			);
		},
	),
);

// Of the X axes only what is shown here: their ranges change with every zoom.
watch(
	graphStore,
	(s) => [
		s.datasets,
		s.series,
		s.xAxes.map((a) => `${a.scale} ${a.xMode}`).join(),
	],
	refresh,
);

export const dataSources = node;

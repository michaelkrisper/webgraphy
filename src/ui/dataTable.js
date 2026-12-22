// The plotted values as a table. A visible control rather than an offscreen
// region: reading exact values off a chart is something everyone wants.

import {
	buildPlotDataTable,
	formatTableValue,
	MAX_TABLE_ROWS,
	plotTableToTsv,
} from "../chart/plotDataTable.js";
import { ClipboardCopy, Download } from "../icons/iconData.js";
import { exportVisibleCsv } from "../services/csvExport.js";
import { graphStore } from "../store/graphStore.js";
import { notify } from "../store/notificationStore.js";
import { formatCount } from "../utils/displayFormat.js";
import { button, openDialog, primaryButton } from "./dialog.js";
import { el } from "./dom.js";
import { icon } from "./icon.js";
import { memo, watch } from "./view.js";
import "./dataTable.css";

/** @typedef {Parameters<typeof buildPlotDataTable>[0]} PlotDataTableInput */
/** @import { PlotTableSeries } from "../chart/plotDataTable.js" */

/** @param {readonly PlotTableSeries[]} tables */
async function copyTables(tables) {
	const rows = tables.reduce((n, table) => n + table.rows.length, 0);
	try {
		// `navigator.clipboard` is absent outside secure contexts.
		if (!navigator.clipboard) throw new Error("Clipboard is unavailable");
		await navigator.clipboard.writeText(plotTableToTsv([...tables]));
		notify({
			kind: "success",
			message: `Copied ${formatCount(rows)} rows to the clipboard`,
		});
	} catch (error) {
		notify({
			kind: "error",
			message: `Could not copy the table: ${error instanceof Error ? error.message : String(error)}`,
		});
	}
}

/** @param {PlotTableSeries} table */
const dataTable = (table) =>
	el(
		"table",
		{ class: "plot-data-table" },
		el(
			"caption",
			null,
			table.name + (table.truncated ? ` (first ${MAX_TABLE_ROWS} rows)` : ""),
		),
		el(
			"thead",
			null,
			el(
				"tr",
				null,
				el("th", { scope: "col" }, table.xAxisName),
				el("th", { scope: "col" }, table.name),
			),
		),
		el(
			"tbody",
			null,
			table.rows.map((row) =>
				el(
					"tr",
					null,
					el("td", null, formatTableValue(row.x, table.xMode)),
					el("td", null, formatTableValue(row.y)),
				),
			),
		),
	);

const tablesOf = memo(
	(
		/** @type {PlotDataTableInput["series"]} */ series,
		/** @type {PlotDataTableInput["datasets"]} */ datasets,
		/** @type {PlotDataTableInput["xAxes"]} */ xAxes,
	) => buildPlotDataTable({ series, datasets, xAxes }),
);

export function openDataTable() {
	const note = `The visible section of each series, sampled exactly as the chart draws it — at most ${MAX_TABLE_ROWS} rows per series.`;

	const dialog = openDialog(
		() => {
			const { series, datasets, xAxes } = graphStore.getState();
			const tables = tablesOf(series, datasets, xAxes);
			const disabled = tables.length === 0;
			return {
				title: "Plotted data",
				description: note,
				class: "plot-data-dialog",
				body: [
					el("p", { class: "plot-data-note" }, note),
					el(
						"div",
						{ class: "plot-data-scroll" },
						disabled
							? el("p", null, "No data series are displayed.")
							: tables.map(dataTable),
					),
				],
				footer: [
					button(
						[icon(ClipboardCopy, 14), "Copy table"],
						"Copies the tables as tab-separated text to paste into a spreadsheet",
						() => void copyTables(tables),
						{ disabled },
					),
					primaryButton(
						[icon(Download, 14), "Export CSV"],
						"Saves every row in the visible range, not just the sampled ones",
						() => void exportVisibleCsv({ series, datasets, xAxes }),
						{ disabled, autofocus: true },
					),
				],
			};
		},
		() => unwatch(),
	);
	// An undo reaches through the dialog.
	const unwatch = watch(
		graphStore,
		(s) => [s.series, s.datasets, s.xAxes],
		dialog.refresh,
	);
}

import { dismissNotification, notify } from "../store/notificationStore.js";
import {
	csvChunks,
	csvFileName,
	csvRowCount,
	datasetCsvTable,
	visibleCsvTables,
} from "../utils/csv-export.js";
/** @import { CsvTable } from "../utils/csv-export.js" */
import { chooseSaveTarget, downloadTarget } from "../utils/fileAccess.js";
/** @import { FileTypeFilter } from "../utils/fileAccess.js" */
/** @import { Dataset, SeriesConfig, XAxisConfig } from "./persistence.js" */

/** Main-thread budget per slice before yielding to input and paint. */
const SLICE_MS = 12;
const ROWS_PER_CHUNK = 1000;
/** Exports above this many rows show a progress toast while they build. */
const PROGRESS_TOAST_ROWS = 200_000;

const yieldToMain = () =>
	/** @type {Promise<void>} */ (new Promise((r) => setTimeout(r, 0)));

/**
 * Builds the CSV as Blob parts in time slices. The columns are read straight
 * from the store's typed arrays, so a worker would first need a full copy of
 * them (transferring would detach the store's buffers); slicing keeps the UI
 * responsive without that copy, and the Blob never holds one giant string.
 * @param {CsvTable} table
 * @returns {Promise<Blob>}
 */
export async function buildCsvBlob(table) {
	/** @type {string[]} */
	const parts = [];
	let deadline = performance.now() + SLICE_MS;
	for (const chunk of csvChunks(table, { rowsPerChunk: ROWS_PER_CHUNK })) {
		parts.push(chunk);
		if (performance.now() >= deadline) {
			await yieldToMain();
			deadline = performance.now() + SLICE_MS;
		}
	}
	return new Blob(parts, { type: "text/csv;charset=utf-8" });
}

/** @type {FileTypeFilter} */
export const CSV_FILE_TYPE = {
	description: "CSV file",
	accept: { "text/csv": [".csv"] },
};

/**
 * Saves one table where the user picks (`ask`) or as a download. Cancelling
 * the picker is silent.
 * @param {CsvTable} table
 * @param {string} fileName
 * @returns {Promise<void>}
 */
async function exportTable(table, fileName, ask = true) {
	const rows = csvRowCount(table);
	/** @type {string | null} */
	let progress = null;
	try {
		// Asked before building, which can outlast the click's user activation.
		const target = ask
			? await chooseSaveTarget(fileName, CSV_FILE_TYPE)
			: downloadTarget(fileName);
		if (!target) return;
		if (rows >= PROGRESS_TOAST_ROWS) {
			progress = notify({
				kind: "info",
				message: `Exporting ${rows.toLocaleString()} rows to ${target.name}…`,
				durationMs: 0,
			});
		}
		await target.write(await buildCsvBlob(table));
		notify({
			kind: "success",
			message: `Exported ${rows.toLocaleString()} rows to ${target.name}`,
		});
	} catch (err) {
		notify({
			kind: "error",
			message: `CSV export failed: ${err instanceof Error ? err.message : String(err)}`,
		});
	} finally {
		if (progress) dismissNotification(progress);
	}
}

/**
 * The whole dataset, calculated columns included.
 * @param {Dataset} ds
 * @returns {Promise<void>}
 */
export function exportDatasetCsv(ds) {
	return exportTable(datasetCsvTable(ds), csvFileName(ds.name));
}

/**
 * The plotted columns of every dataset with a visible series, restricted to
 * its x-axis's current range. One file per dataset: they have different x
 * columns and row sets, so a single rectangular CSV cannot hold them. Only a
 * single file goes through the save picker: a second picker would no longer
 * have the click's user activation, so several files download instead.
 * @param {{ series: readonly SeriesConfig[]; datasets: readonly Dataset[]; xAxes: readonly XAxisConfig[] }} input
 * @returns {Promise<void>}
 */
export async function exportVisibleCsv(input) {
	const tables = visibleCsvTables(input).filter((t) => csvRowCount(t.table) > 0);
	if (tables.length === 0) {
		notify({
			kind: "info",
			message: "No plotted data in the visible range",
		});
		return;
	}
	const ask = tables.length === 1;
	for (const { dataset, table } of tables) {
		await exportTable(table, csvFileName(dataset.name, "-visible"), ask);
	}
}

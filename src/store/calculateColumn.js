/** @import { DataColumn, Dataset } from "../services/persistence.js" */
import { getColumnIndex } from "../utils/columns.js";
import { evaluateFormulaInWorker } from "../workers/formulaClient.js";

/**
 * Has the worker compute a column. Rejects with what is wrong with the formula.
 * @param {Dataset} dataset
 * @param {string} name of the new column
 * @param {string} formula
 * @returns {Promise<{ column: DataColumn, xColumn?: DataColumn }>} with
 *   `xColumn` when the result has rows of its own (avgDay, avgHour, …)
 */
export async function calculateColumn(dataset, name, formula) {
	const { id: datasetId, columns, data, rowCount } = dataset;
	// Only needed here and in the formula editor, so not part of the start.
	const { compileFormula, matchRegressionFormula } = await import(
		"../utils/formula.js"
	);
	/** @type {number[]} */
	let used;
	const regression = matchRegressionFormula(formula);
	if (regression) {
		if ("error" in regression) throw new Error(regression.error);
		// The worker knows them by their place: x, then y.
		used = [dataset.xAxisColumn, regression.column].map((column) =>
			getColumnIndex(dataset, column),
		);
		if (used.includes(-1))
			throw new Error(`Column not found: ${regression.column}`);
	} else {
		const { usedColumnIndices, error } = compileFormula(formula, columns);
		if (error) throw new Error(error);
		used = usedColumnIndices;
	}
	const { type, error, newColumn, sparseXColumn } =
		await evaluateFormulaInWorker({
			datasetId,
			name,
			formula,
			columns,
			rowCount,
			columnData: used.map((i) => ({
				data: data[i].data,
				refPoint: data[i].refPoint,
			})),
		});
	if (type === "error" || !newColumn)
		throw new Error(error || "Calculation failed");
	return { column: { ...newColumn, formula }, xColumn: sparseXColumn };
}

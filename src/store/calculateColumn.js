/** @import { DataColumn, Dataset } from "../services/persistence.js" */
import { getColumnIndex } from "../utils/columns.js";
import { connect } from "../workers/calls.js";
/** @import { Call } from "../workers/calls.js" */
/** @import { FormulaFunctions } from "../workers/formula.worker.js" */

/** @type {Call<FormulaFunctions>} */
const formulaWorker = connect(
	new URL("../workers/formula.worker.js", import.meta.url),
);

/**
 * Has the worker compute a column. Rejects with what is wrong with the formula.
 * @param {Dataset} dataset
 * @param {string} formula
 * @returns {Promise<{ column: DataColumn, xColumn?: DataColumn }>} with
 *   `xColumn` when the result has rows of its own (avgDay, avgHour, …)
 */
export async function calculateColumn(dataset, formula) {
	const { columns, data, rowCount } = dataset;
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
	const { column, xColumn } = await formulaWorker("evaluateFormulaSync", {
		formula,
		columns,
		rowCount,
		columnData: used.map((i) => ({
			data: data[i].data,
			refPoint: data[i].refPoint,
		})),
	});
	return { column: { ...column, formula }, xColumn };
}

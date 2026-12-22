/// <reference lib="webworker" />

import { evaluateFormulaSync } from "../utils/formula.js";
/**
 * @import {
 *   FormulaEvaluationResult,
 *   FormulaWorkerParams,
 * } from "../utils/formula.js"
 */

self.onmessage = (/** @type {MessageEvent<FormulaWorkerParams>} */ ev) => {
	const params = ev.data;
	try {
		const result = { ...evaluateFormulaSync(params), id: params.id };
		/** @type {ArrayBuffer[]} */
		const transferables = [];
		if (result.newColumn)
			transferables.push(
				/** @type {ArrayBuffer} */ (result.newColumn.data.buffer),
			);
		if (result.sparseXColumn)
			transferables.push(
				/** @type {ArrayBuffer} */ (result.sparseXColumn.data.buffer),
			);
		/** @type {DedicatedWorkerGlobalScope} */ (self).postMessage(
			result,
			transferables,
		);
	} catch (err) {
		/** @type {FormulaEvaluationResult} */
		const response = {
			id: params.id,
			type: "error",
			error: err instanceof Error ? err.message : String(err),
		};
		/** @type {DedicatedWorkerGlobalScope} */ (self).postMessage(response);
	}
};

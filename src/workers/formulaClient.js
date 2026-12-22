/**
 * @import {
 *   FormulaEvaluationResult,
 *   FormulaWorkerParams,
 * } from "../utils/formula.js"
 */
import { WorkerClient } from "./WorkerClient.js";

/**
 * @type {WorkerClient<FormulaWorkerParams & { id: number }, FormulaEvaluationResult, FormulaEvaluationResult>}
 */
const client = new WorkerClient(
	() =>
		new Worker(new URL("./formula.worker.js", import.meta.url), {
			type: "module",
		}),
	(data, resolve) => {
		resolve(data);
	},
);

/**
 * @param {FormulaWorkerParams} params
 * @returns {Promise<FormulaEvaluationResult>}
 */
export function evaluateFormulaInWorker(params) {
	return client.request((id) => ({ ...params, id }));
}

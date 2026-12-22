/**
 * @typedef {object} FormulaContext
 * @property {Record<number, number[]>} queues
 * @property {Record<number, number>} sums
 * @property {Record<number, number>} sumsSq
 * @property {Record<number, number>} counts Finite values currently inside a count-based rolling window.
 * @property {Record<number, number>} stdEvictions rollingStd evictions since its window moments were last recomputed.
 * @property {Record<number, { t: number; v: number }[]>} timeQueues
 * @property {Record<number, number>} timeSums
 * @property {Record<number, number>} groupSums
 * @property {Record<number, number>} groupCounts
 * @property {Record<number, string | number>} groupLastKey
 * @property {Record<number, number[]>} lagBuffers
 * @property {Record<number, number>} prevVals
 * @property {Record<number, boolean>} hasPrev
 * @property {Record<number, number>} cumState
 * @property {Record<number, boolean>} cumHas
 * @property {Record<number, { estimate: number; errorCov: number; measurementNoise: number }>} filterState
 */

/**
 * @typedef {object} FormulaResult
 * @property {(rowValues: number[], ctx?: FormulaContext) => number} evaluate
 * @property {number[]} usedColumnIndices
 * @property {string} [error]
 * @property {number} [errorPos]
 * @property {() => FormulaContext} [createContext]
 * @property {string} [expression]
 */

/**
 * @typedef {(
 *   | { type: "NUMBER"; value: number; pos: number }
 *   | { type: "VAR"; index: number; pos: number }
 *   | { type: "OP"; value: string; prec: number; assoc: "L" | "R"; unary?: boolean; pos: number }
 *   | { type: "FUNC"; value: string; id: number; args?: number; constN?: number; pos: number }
 *   | { type: "CONST"; value: number; pos: number }
 *   | { type: "LPAREN"; pos: number }
 *   | { type: "RPAREN"; pos: number }
 *   | { type: "COMMA"; pos: number }
 * )} Token
 */

export class FormulaError extends Error {
	/** @type {number} */
	pos;
	/**
	 * @param {string} message
	 * @param {number} pos
	 */
	constructor(message, pos) {
		super(message);
		this.pos = pos;
	}
}

/** @typedef {"day" | "hour" | "minute" | "second"} Granularity */

/**
 * @typedef {object} FormulaWorkerParams
 * @property {number} [id] Request id, assigned by the worker client to correlate responses.
 * @property {string} datasetId
 * @property {string} name
 * @property {string} formula
 * @property {string[]} columns
 * @property {number} rowCount
 * @property {{ data: Float32Array; refPoint: number }[]} columnData
 */

/**
 * @typedef {object} FormulaEvaluationResult
 * @property {number} [id] Echoes the originating request id so concurrent calls can be matched.
 * @property {"success" | "error"} type
 * @property {{ isFloat64: boolean; refPoint: number; bounds: { min: number; max: number }; data: Float32Array; formula?: string }} [newColumn]
 * @property {{ isFloat64: boolean; refPoint: number; bounds: { min: number; max: number }; data: Float32Array }} [sparseXColumn]
 * @property {string} [datasetId]
 * @property {string} [name]
 * @property {string} [error]
 */

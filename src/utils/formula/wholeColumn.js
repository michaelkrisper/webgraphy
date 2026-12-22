import { processRawColumn } from "../data-processing.js";
import {
	exponentialRegression,
	kdeSmoothing,
	linearRegression,
	logisticRegression,
	polynomialRegression,
} from "../regression.js";
/**
 * @import {
 *   FormulaWorkerParams,
 *   FormulaEvaluationResult,
 *   Granularity,
 * } from "./types.js"
 */
import { FormulaError } from "./types.js";
import { compileFormula } from "./compile.js";
import { toMillis } from "./date.js";
import { matchRegressionFormula } from "./regressionMatch.js";

// ── Whole-column passes (regression + group-aggregate) ─────────────────────

/**
 * Runs a whole-column regression. Returns null when `formula` is not a
 * regression call; throws a FormulaError when it is one but is malformed or
 * references an unknown column, so it never falls through to the row-wise
 * compiler with the [x, y] payload (which would silently evaluate the x column).
 * @param {string} formula
 * @param {string[]} columns
 * @param {number} rowCount
 * @param {{ data: Float32Array; refPoint: number }[]} columnData
 * @returns {Float64Array | null}
 */
export function tryRegressionFormula(formula, columns, rowCount, columnData) {
	const spec = matchRegressionFormula(formula);
	if (!spec) return null;
	if ("error" in spec) throw new FormulaError(spec.error, 0);

	const colName = spec.column;
	// Callers (graphStore.addCalculatedColumn) pass columnData as [x, y]
	// in fixed order. We only need to validate the column name exists in
	// the dataset; the positional contract supplies the data.
	const colExists = columns.some(
		(c) => c === colName || c.endsWith(`: ${colName}`),
	);
	if (!colExists) throw new FormulaError(`Column not found: ${colName}`, 0);

	const xData = columnData[0]?.data;
	const yData = columnData[1]?.data;
	if (!xData || !yData)
		throw new FormulaError("Regression needs the x and y column data", 0);
	const xRef = columnData[0].refPoint || 0;
	const yRef = columnData[1].refPoint || 0;
	const xArr = new Float64Array(rowCount);
	const yArr = new Float64Array(rowCount);
	for (let i = 0; i < rowCount; i++) {
		xArr[i] = xData[i] + xRef;
		yArr[i] = yData[i] + yRef;
	}

	switch (spec.name) {
		case "linreg":
			return linearRegression(xArr, yArr);
		case "polyreg":
			return polynomialRegression(xArr, yArr, spec.param ?? 3);
		case "expreg":
			return exponentialRegression(xArr, yArr);
		case "logreg":
			return logisticRegression(xArr, yArr);
		case "kde":
			return kdeSmoothing(xArr, yArr, spec.param);
	}
}

/**
 * @param {RegExpMatchArray} groupAvgMatch
 * @param {string} formula
 * @param {string[]} columns
 * @param {number} rowCount
 * @param {{ data: Float32Array; refPoint: number }[]} columnData
 * @param {string} [datasetId]
 * @param {string} [name]
 * @returns {FormulaEvaluationResult}
 */
export function evaluateGroupAverage(
	groupAvgMatch,
	formula,
	columns,
	rowCount,
	columnData,
	datasetId,
	name,
) {
	const granularity = /** @type {Granularity} */ (
		groupAvgMatch[1].toLowerCase()
	);
	const align = /** @type {"l" | "c" | "r"} */ (
		groupAvgMatch[2]?.toLowerCase() ?? "c"
	);
	const colName = groupAvgMatch[3];

	const compiled = compileFormula(formula, columns);
	if (compiled.error) {
		return { type: "error", error: compiled.error };
	}

	const timeColIdx = columns.findIndex(
		(c) => c.toLowerCase().includes("time") || c.toLowerCase().includes("date"),
	);
	// Mirror compileFormula's ensureTimeColumn fallback: column 0 stands in
	// when no explicit time/date column exists.
	const timeGlobalIdx = timeColIdx === -1 ? 0 : timeColIdx;
	const valueGlobalIdx = (() => {
		let idx = columns.indexOf(colName);
		if (idx === -1)
			idx = columns.findIndex((c) => c.endsWith(`: ${colName}`) || c === colName);
		return idx;
	})();
	if (valueGlobalIdx === -1) {
		return { type: "error", error: `Column not found: ${colName}` };
	}

	const localTimeIdx = compiled.usedColumnIndices.indexOf(timeGlobalIdx);
	const localValueIdx = compiled.usedColumnIndices.indexOf(valueGlobalIdx);
	if (localTimeIdx === -1 || localValueIdx === -1) {
		return { type: "error", error: "Could not resolve column indices" };
	}

	const timeCol = columnData[localTimeIdx];
	const valCol = columnData[localValueIdx];

	// Cached key reuse — incrementing through rows usually hits the same bucket.
	const cacheDate = new Date();
	let lastMs = NaN;
	let lastKey = 0;
	/**
	 * @param {number} t
	 * @returns {number}
	 */
	const getKey = (t) => {
		const ms = toMillis(t);
		if (ms === lastMs) return lastKey;
		lastMs = ms;
		cacheDate.setTime(ms);
		if (granularity === "second") cacheDate.setMilliseconds(0);
		else if (granularity === "minute") cacheDate.setSeconds(0, 0);
		else if (granularity === "hour") cacheDate.setMinutes(0, 0, 0);
		else if (granularity === "day") cacheDate.setHours(0, 0, 0, 0);
		lastKey = cacheDate.getTime();
		return lastKey;
	};

	/** @type {Map<number, number>} */
	const groupSums = new Map();
	/** @type {Map<number, number>} */
	const groupCounts = new Map();
	/** @type {Map<number, number>} */
	const groupFirst = new Map();
	/** @type {Map<number, number>} */
	const groupLast = new Map();
	for (let i = 0; i < rowCount; i++) {
		const t = timeCol.data[i] + timeCol.refPoint;
		const v = valCol.data[i] + valCol.refPoint;
		const key = getKey(t);
		groupSums.set(key, (groupSums.get(key) ?? 0) + v);
		groupCounts.set(key, (groupCounts.get(key) ?? 0) + 1);
		if (!groupFirst.has(key)) groupFirst.set(key, i);
		groupLast.set(key, i);
	}

	/** @type {number[]} */
	const repXVals = [];
	/** @type {number[]} */
	const repYVals = [];
	groupFirst.forEach((firstIdx, key) => {
		const lastIdx = /** @type {number} */ (groupLast.get(key));
		/** @type {number} */
		let repIdx;
		if (align === "l") repIdx = firstIdx;
		else if (align === "r") repIdx = lastIdx;
		else repIdx = Math.round((firstIdx + lastIdx) / 2);
		repXVals.push(timeCol.data[repIdx] + timeCol.refPoint);
		repYVals.push(
			/** @type {number} */ (groupSums.get(key)) /
				/** @type {number} */ (groupCounts.get(key)),
		);
	});

	const compactX = new Float64Array(repXVals);
	const compactY = new Float64Array(repYVals);
	const orderLen = compactX.length;
	const order = new Uint32Array(orderLen);
	for (let i = 0; i < orderLen; i++) order[i] = i;
	order.sort((a, b) => compactX[a] - compactX[b]);
	const sortedX = new Float64Array(orderLen);
	const sortedY = new Float64Array(orderLen);
	for (let i = 0; i < orderLen; i++) {
		sortedX[i] = compactX[order[i]];
		sortedY[i] = compactY[order[i]];
	}

	const processedX = processRawColumn(sortedX);
	const processedY = processRawColumn(sortedY);
	return {
		type: "success",
		newColumn: {
			isFloat64: false,
			refPoint: processedY.refPoint,
			bounds: processedY.bounds,
			data: processedY.data,
		},
		sparseXColumn: {
			isFloat64: false,
			refPoint: processedX.refPoint,
			bounds: processedX.bounds,
			data: processedX.data,
		},
		datasetId,
		name,
	};
}

/**
 * Matches the top-level rolling call that should drive alignment.
 * Handles legacy avgN/avgNs… and new rolling/rollingC/rollingR/rollingTime[CR].
 *
 * Capture groups: 1=N (rows or seconds, may be absent for new form), 2=unit
 *   (s|m|h|d, may be absent), 3=alignment (c|l|r, may be absent),
 *   4=N when the new-form 2nd arg is a literal.
 */
export const ROLLING_TOP_LEVEL =
	/^(?:avg(\d+)(s|m|h|d)?([lcr])?|rolling(time)?([cr])?)\s*\(/i;

/**
 * @param {string} formula
 * @param {Float64Array} resultData
 * @param {number} rowCount
 * @param {{ data: Float32Array; refPoint: number }[]} columnData
 */
export function applyRollingAverageAlignment(
	formula,
	resultData,
	rowCount,
	columnData,
) {
	const trimmed = formula.trim();
	const m = trimmed.match(ROLLING_TOP_LEVEL);
	if (!m) return;

	/** @type {number} */
	let num;
	/** @type {string | undefined} */
	let unit;
	/** @type {"l" | "c" | "r"} */
	let align;

	if (m[1]) {
		// legacy avgN[s|m|h|d][c|l|r]
		num = parseInt(m[1], 10);
		unit = m[2]?.toLowerCase();
		align = /** @type {"l" | "c" | "r"} */ (m[3]?.toLowerCase()) ?? "c";
	} else {
		// new rolling(...)/rollingTime(...) — need to find the N literal inside
		const isTime = !!m[4];
		const alignChar = m[5]?.toLowerCase();
		align = /** @type {"l" | "c" | "r"} */ (alignChar) ?? "l";
		unit = isTime ? "s" : undefined;
		// Extract the second top-level argument as the constant N.
		const open = trimmed.indexOf("(");
		let depth = 0;
		let argStart = open + 1;
		let secondArg = "";
		for (let i = open; i < trimmed.length; i++) {
			const c = trimmed[i];
			if (c === "(") depth++;
			else if (c === ")") {
				depth--;
				if (depth === 0) {
					secondArg = trimmed.substring(argStart, i).trim();
					break;
				}
			} else if (c === "," && depth === 1) {
				argStart = i + 1;
			}
		}
		const n = parseFloat(secondArg);
		if (!Number.isFinite(n)) return;
		num = n;
	}

	let shift = 0;
	if (unit) {
		if (align !== "l") {
			let windowSec = num;
			if (unit === "m") windowSec = num * 60;
			else if (unit === "h") windowSec = num * 3600;
			else if (unit === "d") windowSec = num * 86400;

			const timeColData = columnData[0];
			if (timeColData && rowCount > 1) {
				const sampleSize = Math.min(rowCount - 1, 200);
				const step = Math.max(1, Math.floor((rowCount - 1) / sampleSize));
				let totalInterval = 0;
				let count = 0;
				for (let i = 0; i < rowCount - 1; i += step) {
					const t0 = timeColData.data[i] + timeColData.refPoint;
					const t1 = timeColData.data[i + 1] + timeColData.refPoint;
					const dtMs = Math.abs(toMillis(t1) - toMillis(t0));
					if (dtMs > 0) {
						totalInterval += dtMs;
						count++;
					}
				}
				if (count > 0) {
					const medianIntervalSec = totalInterval / count / 1000;
					const halfRows = Math.round(windowSec / 2 / medianIntervalSec);
					shift = align === "c" ? halfRows : windowSec / medianIntervalSec - 1;
					if (align === "r") shift = Math.round(windowSec / medianIntervalSec) - 1;
				}
			}
		}
	} else {
		if (align === "c") shift = Math.floor(num / 2);
		else if (align === "r") shift = num - 1;
	}

	if (shift > 0 && shift < rowCount) {
		const out = new Float64Array(rowCount);
		for (let i = 0; i < rowCount - shift; i++) out[i] = resultData[i + shift];
		for (let i = rowCount - shift; i < rowCount; i++)
			out[i] = resultData[rowCount - 1];
		resultData.set(out);
	}
}

/**
 * @param {FormulaWorkerParams} params
 * @returns {FormulaEvaluationResult}
 */
export function evaluateFormulaSync(params) {
	const { datasetId, name, formula, columns, rowCount, columnData } = params;

	try {
		const regressionResult = tryRegressionFormula(
			formula,
			columns,
			rowCount,
			columnData,
		);
		if (regressionResult) {
			const processed = processRawColumn(regressionResult);
			return {
				type: "success",
				newColumn: {
					isFloat64: false,
					refPoint: processed.refPoint,
					bounds: processed.bounds,
					data: processed.data,
				},
				datasetId,
				name,
			};
		}

		const groupAvgMatch = formula
			.trim()
			.match(/^avg(day|hour|minute|second)([lcr])?\(\[(.+)\]\)$/i);
		if (groupAvgMatch) {
			return evaluateGroupAverage(
				groupAvgMatch,
				formula,
				columns,
				rowCount,
				columnData,
				datasetId,
				name,
			);
		}

		const { evaluate, usedColumnIndices, error, createContext } = compileFormula(
			formula,
			columns,
		);
		if (error) return { type: "error", error };

		const resultData = new Float64Array(rowCount);
		const rowValues = new Array(usedColumnIndices.length);
		const ctx = createContext ? createContext() : undefined;

		for (let i = 0; i < rowCount; i++) {
			for (let j = 0; j < usedColumnIndices.length; j++) {
				rowValues[j] = columnData[j].data[i] + columnData[j].refPoint;
			}
			resultData[i] = evaluate(rowValues, ctx);
		}

		applyRollingAverageAlignment(formula, resultData, rowCount, columnData);

		const processed = processRawColumn(resultData);

		return {
			type: "success",
			newColumn: {
				isFloat64: false,
				refPoint: processed.refPoint,
				bounds: processed.bounds,
				data: processed.data,
			},
			datasetId,
			name,
		};
	} catch (err) {
		return {
			type: "error",
			error: err instanceof Error ? err.message : String(err),
		};
	}
}

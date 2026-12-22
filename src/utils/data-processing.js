/**
 * @typedef {object} ProcessedColumn
 * @property {Float32Array} data
 * @property {number} refPoint
 * @property {{ min: number; max: number }} bounds
 */

/**
 * Processes a raw column of data into a format suitable for Webgraphy.
 * Calculates reference point, relative data (Float32Array), and bounds.
 * @param {Float64Array | number[]} sourceData
 * @returns {ProcessedColumn}
 */
export function processRawColumn(sourceData) {
	const rowCount = sourceData.length;

	let min = Infinity,
		max = -Infinity;
	let refPoint = 0;

	const colData = new Float32Array(rowCount);
	let startIdx = 0;

	// Find reference point first (usually row 0, but could be later if NaN)
	// Any NaNs before the reference point are copied as NaN
	for (; startIdx < rowCount; startIdx++) {
		const val = sourceData[startIdx];
		if (val !== null && typeof val === "number" && !Number.isNaN(val)) {
			refPoint = val;
			break;
		}
		colData[startIdx] = NaN;
	}

	// Single pass for the rest of the data: calculate bounds and relative data
	for (let i = startIdx; i < rowCount; i++) {
		const val = sourceData[i];
		if (val !== null && typeof val === "number" && !Number.isNaN(val)) {
			if (val < min) min = val;
			if (val > max) max = val;

			const relativeVal = /** @type {number} */ (val) - refPoint;
			colData[i] = relativeVal;
		} else {
			colData[i] = NaN;
		}
	}

	return {
		data: colData,
		refPoint,
		bounds: { min, max },
	};
}

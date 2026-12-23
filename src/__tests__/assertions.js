import assert from "node:assert/strict";

/**
 * Two numbers agree to that many decimals.
 * @param {number} actual
 * @param {number} expected
 * @param {number} [digits]
 * @param {string} [message]
 */
export function near(actual, expected, digits = 2, message = "") {
	assert.ok(
		actual === expected || Math.abs(actual - expected) < 10 ** -digits / 2,
		`${message} ${actual} is not near ${expected}`.trim(),
	);
}

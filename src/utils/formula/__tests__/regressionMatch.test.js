import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { matchRegressionFormula } from "../regressionMatch.js";

describe("matchRegressionFormula", () => {
	it("returns null for non-regression formulas", () => {
		assert.equal(matchRegressionFormula("[y] * 2"), null);
		assert.equal(matchRegressionFormula("2 * linreg([y])"), null);
		assert.equal(matchRegressionFormula("linear([y])"), null);
	});

	for (const [formula, spec] of [
		["linreg([y])", { name: "linreg", column: "y" }],
		["  LINREG ( [y] )  ", { name: "linreg", column: "y" }],
		["polyreg([y])", { name: "polyreg", column: "y" }],
		["polyreg([y], 2)", { name: "polyreg", column: "y", param: 2 }],
		["expreg([a b])", { name: "expreg", column: "a b" }],
		["logreg([y])", { name: "logreg", column: "y" }],
		["kde([y])", { name: "kde", column: "y" }],
		["kde([y], 1.5)", { name: "kde", column: "y", param: 1.5 }],
		["kde([y], 1e3)", { name: "kde", column: "y", param: 1000 }],
		["kde([y], 2.5E-2)", { name: "kde", column: "y", param: 0.025 }],
		["kde([y], .5)", { name: "kde", column: "y", param: 0.5 }],
	])
		it(`matches ${formula}`, () => {
			assert.deepEqual(matchRegressionFormula(formula), spec);
		});

	for (const [formula, error] of [
		["linreg([y])*2", "must be the entire formula"],
		["linreg([y]) + [x]", "must be the entire formula"],
		["kde([y], [x])", "must be the entire formula"],
		["linreg(y)", "must be the entire formula"],
		["polyreg([y], 2.5)", "degree must be a whole number"],
		["kde([y], 0)", "bandwidth must be a positive number"],
		["linreg([y], 2)", "expected 1 argument(s), got 2"],
	])
		it(`rejects ${formula}`, () => {
			const r = matchRegressionFormula(formula);
			assert.ok((r && "error" in r ? r.error : null).includes(error));
		});
});

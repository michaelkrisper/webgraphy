import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { near } from "../../../__tests__/assertions.js";

import { evaluateGroupAverage, tryRegressionFormula } from "../wholeColumn.js";

/**
 * `tryRegressionFormula` and `evaluateGroupAverage` produce columns the user
 * reads as analysis rather than as raw data, so a wrong dispatch or a silently
 * dropped column is invisible in the chart. They are driven directly here
 * instead of through the store.
 */

/** Columns arrive pre-split as Float32 deltas plus a reference point. */
const asColumn = (values) => ({
	data: Float32Array.from(values),
	refPoint: 0,
});

describe("tryRegressionFormula", () => {
	const columns = ["Time", "Value"];
	// y = 2x + 1 exactly, so every fit has an unambiguous answer.
	const x = [0, 1, 2, 3, 4, 5];
	const y = x.map((v) => 2 * v + 1);
	const columnData = [asColumn(x), asColumn(y)];

	it("returns null for a formula that is not a regression", () => {
		assert.equal(
			tryRegressionFormula("[Value] * 2", columns, x.length, columnData),
			null,
		);
	});

	it("throws when the referenced column is unknown", () => {
		// Returning null here used to fall through to the row-wise compiler,
		// which evaluated the positional x column instead.
		assert.throws(
			() =>
				tryRegressionFormula("linreg([Missing])", columns, x.length, columnData),
			/Column not found: Missing/,
		);
	});

	for (const formula of [
		"linreg([Value])*2",
		"linreg([Value]) + 1",
		"polyreg([Value], 2.5)",
		"expreg([Value], 2)",
	])
		it(`rejects ${formula} instead of evaluating the x column`, () => {
			assert.throws(() =>
				tryRegressionFormula(formula, columns, x.length, columnData),
			);
		});

	it("accepts a kde bandwidth in scientific notation", () => {
		const sci = tryRegressionFormula(
			"kde([Value], 15e-1)",
			columns,
			x.length,
			columnData,
		);
		const dec = tryRegressionFormula(
			"kde([Value], 1.5)",
			columns,
			x.length,
			columnData,
		);
		assert.deepEqual(sci, dec);
	});

	it("resolves a column given by its bare name after a dataset prefix", () => {
		// Columns are stored as "Dataset: Column"; formulas reference the tail.
		const prefixed = ["Time", "Demo: Value"];
		const result = tryRegressionFormula(
			"linreg([Value])",
			prefixed,
			x.length,
			columnData,
		);
		assert.notEqual(result, null);
		assert.equal(result?.length, x.length);
	});

	it("throws when the positional column data is missing", () => {
		// The caller passes [x, y] positionally; a single column means the
		// regression has nothing to fit against.
		assert.throws(() =>
			tryRegressionFormula("linreg([Value])", columns, x.length, [asColumn(x)]),
		);
	});

	it("fits epoch-scale Float32 + refPoint columns precisely", () => {
		// Timestamps arrive as Float32 deltas from a refPoint; the fit must see
		// the reconstructed doubles and must not cancel on their magnitude.
		const n = 10_000;
		const xCol = {
			data: Float32Array.from({ length: n }, (_, i) => i),
			refPoint: 1.7e9,
		};
		const yCol = asColumn(Array.from({ length: n }, (_, i) => 0.5 * i + 5));
		const result = tryRegressionFormula("linreg([Value])", columns, n, [
			xCol,
			yCol,
		]);
		near(result?.[0], 5, 6);
		near(result?.[n - 1], 0.5 * (n - 1) + 5, 6);
	});

	it("fits a linear regression", () => {
		const result = tryRegressionFormula(
			"linreg([Value])",
			columns,
			x.length,
			columnData,
		);
		assert.notEqual(result, null);
		for (let i = 0; i < x.length; i++) {
			near(result?.[i], y[i], 4);
		}
	});

	it("dispatches every regression pattern to a finite result", () => {
		// One case per regression form: a matcher typo or a
		// missing switch arm shows up as a null here.
		const formulas = [
			"linreg([Value])",
			"polyreg([Value], 2)",
			"polyreg([Value])",
			"expreg([Value])",
			"logreg([Value])",
			"kde([Value])",
			"kde([Value], 1.5)",
		];
		for (const formula of formulas) {
			const result = tryRegressionFormula(formula, columns, x.length, columnData);
			assert.notEqual(result, null, formula);
			assert.equal(result?.length, x.length, formula);
			for (let i = 0; i < x.length; i++) {
				assert.equal(Number.isFinite(result?.[i]), true, `${formula} @${i}`);
			}
		}
	});

	it("is case-insensitive and tolerates surrounding whitespace", () => {
		const result = tryRegressionFormula(
			"  LINREG([Value])  ",
			columns,
			x.length,
			columnData,
		);
		assert.notEqual(result, null);
	});

	it("applies the reference point offset before fitting", () => {
		// Large timestamps are stored as small Float32 deltas plus a refPoint;
		// fitting the deltas alone would silently shift the result.
		const offsetData = [
			{ data: Float32Array.from(x), refPoint: 1_000_000 },
			asColumn(y),
		];
		const result = tryRegressionFormula(
			"linreg([Value])",
			columns,
			x.length,
			offsetData,
		);
		assert.notEqual(result, null);
		for (let i = 0; i < x.length; i++) {
			near(result?.[i], y[i], 3);
		}
	});
});

describe("evaluateGroupAverage", () => {
	const columns = ["Time", "Value"];
	const HOUR_SECONDS = 3600;
	// Four samples spread over two whole hours, two per hour.
	const times = [0, 60, HOUR_SECONDS, HOUR_SECONDS + 60];
	const values = [10, 20, 100, 200];
	// columnData is indexed by compileFormula's usedColumnIndices, i.e. in the
	// order the formula references columns — the referenced value column first,
	// then the time column appended by ensureTimeColumn. Not the global order.
	const columnData = [asColumn(values), asColumn(times)];

	// Same pattern evaluateFormulaSync uses to route into the group pass.
	const matchFor = (formula) => {
		const m = formula
			.trim()
			.match(/^avg(day|hour|minute|second)([lcr])?\(\[(.+)\]\)$/i);
		assert.notEqual(m, null, `pattern did not match ${formula}`);
		return m;
	};

	it("averages values within each time bucket", () => {
		const formula = "avghour([Value])";
		const result = evaluateGroupAverage(
			matchFor(formula),
			formula,
			columns,
			times.length,
			columnData,
		);

		assert.equal(result.type, "success");
		if (result.type !== "success") return;
		// Two hourly buckets -> a compact two-row sub-dataset.
		assert.equal(result.newColumn?.data.length, 2);
		assert.equal(result.sparseXColumn?.data.length, 2);

		const ys = Array.from(result.newColumn.data).map(
			(v) => v + result.newColumn.refPoint,
		);
		near(ys[0], 15, 4);
		near(ys[1], 150, 4);
	});

	it("reports an unknown value column instead of producing a column", () => {
		const formula = "avghour([Nope])";
		const result = evaluateGroupAverage(
			matchFor(formula),
			formula,
			columns,
			times.length,
			columnData,
		);

		assert.equal(result.type, "error");
		if (result.type !== "error") return;
		assert.ok(result.error.includes("Nope"));
	});

	it("surfaces a compile error from the underlying formula", () => {
		const formula = "avghour([Value])";
		const result = evaluateGroupAverage(
			matchFor(formula),
			// A formula the compiler rejects; the group pass must not swallow it.
			"[Value] +",
			columns,
			times.length,
			columnData,
		);

		assert.equal(result.type, "error");
	});

	it("places the representative point according to the alignment flag", () => {
		const read = (formula) => {
			const result = evaluateGroupAverage(
				matchFor(formula),
				formula,
				columns,
				times.length,
				columnData,
			);
			assert.equal(result.type, "success");
			if (result.type !== "success") return [];
			return Array.from(result.sparseXColumn.data).map(
				(v) => v + result.sparseXColumn.refPoint,
			);
		};

		const left = read("avghourl([Value])");
		const right = read("avghourr([Value])");
		const centre = read("avghour([Value])");

		// Left anchors on the first sample of the bucket, right on the last,
		// and the default sits between them.
		assert.equal(left[0], times[0]);
		assert.equal(right[0], times[1]);
		assert.ok(centre[0] >= left[0]);
		assert.ok(centre[0] <= right[0]);
	});

	it("buckets by the requested granularity", () => {
		const formula = "avgminute([Value])";
		const result = evaluateGroupAverage(
			matchFor(formula),
			formula,
			columns,
			times.length,
			columnData,
		);

		assert.equal(result.type, "success");
		if (result.type !== "success") return;
		// Minute buckets keep all four samples apart, unlike the hourly case.
		assert.equal(result.newColumn?.data.length, 4);
	});

	it("passes the dataset id and name through to the result", () => {
		const formula = "avghour([Value])";
		const result = evaluateGroupAverage(
			matchFor(formula),
			formula,
			columns,
			times.length,
			columnData,
			"ds-1",
			"Hourly",
		);

		assert.equal(result.type, "success");
		if (result.type !== "success") return;
		assert.equal(result.datasetId, "ds-1");
		assert.equal(result.name, "Hourly");
	});

	it("emits rows in ascending x even when the input is unordered", () => {
		const unorderedTimes = [HOUR_SECONDS, 0, HOUR_SECONDS + 60, 60];
		const unorderedValues = [100, 10, 200, 20];
		const formula = "avghour([Value])";

		const result = evaluateGroupAverage(
			matchFor(formula),
			formula,
			columns,
			unorderedTimes.length,
			[asColumn(unorderedValues), asColumn(unorderedTimes)],
		);

		assert.equal(result.type, "success");
		if (result.type !== "success") return;
		const xs = Array.from(result.sparseXColumn.data).map(
			(v) => v + result.sparseXColumn.refPoint,
		);
		for (let i = 1; i < xs.length; i++) {
			assert.ok(xs[i] >= xs[i - 1]);
		}
	});
});

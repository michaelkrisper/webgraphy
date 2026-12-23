import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { near } from "../../../__tests__/assertions.js";

import {
	evaluateAggregate,
	evaluateBucketFunc,
	evaluateRolling,
	evaluateRowRelative,
	evaluateFuncToken,
} from "../evaluate.js";

describe("evaluateAggregate", () => {
	it("evaluates aggregates with explicit args", () => {
		assert.equal(evaluateAggregate("sum", [1, 2, 3], [], []), 6);
		assert.equal(evaluateAggregate("avg", [1, 2, 3], [], []), 2);
		assert.equal(evaluateAggregate("min", [1, 2, 3], [], []), 1);
		assert.equal(evaluateAggregate("max", [1, 2, 3], [], []), 3);
		assert.equal(evaluateAggregate("median", [1, 2, 3], [], []), 2);
		assert.equal(evaluateAggregate("var", [1, 2, 3], [], []), 1);
		assert.equal(evaluateAggregate("std", [1, 2, 3], [], []), 1);
		assert.equal(evaluateAggregate("unknown", [1, 2, 3], [], []), NaN);
	});

	it("evaluates aggregates with rowValues when args is empty", () => {
		const rowValues = [10, 20, 30, 40];
		const indices = [1, 3];
		assert.equal(evaluateAggregate("sum", [], rowValues, indices), 60);
		assert.equal(evaluateAggregate("avg", [], rowValues, indices), 30);
		assert.equal(evaluateAggregate("min", [], rowValues, indices), 20);
		assert.equal(evaluateAggregate("max", [], rowValues, indices), 40);
	});

	it("handles empty values", () => {
		assert.equal(evaluateAggregate("sum", [], [], []), 0);
		assert.equal(evaluateAggregate("avg", [], [], []), 0);
		assert.equal(evaluateAggregate("min", [], [], []), NaN);
		assert.equal(evaluateAggregate("max", [], [], []), NaN);
	});
});

describe("evaluateFuncToken", () => {
	it("evaluates basic math functions", () => {
		const token = (val) => ({
			type: "FUNC",
			value: val,
			id: 1,
			pos: 0,
		});

		assert.equal(evaluateFuncToken(token("pow"), [2, 3], [], [], 0), 8);
		assert.equal(evaluateFuncToken(token("mod"), [5, 2], [], [], 0), 1);
		assert.equal(evaluateFuncToken(token("logn"), [10, 100], [], [], 0), 2);
		assert.equal(
			evaluateFuncToken(token("atan2"), [1, 1], [], [], 0),
			Math.atan2(1, 1),
		);
		assert.equal(evaluateFuncToken(token("hypot"), [3, 4], [], [], 0), 5);
		assert.equal(evaluateFuncToken(token("clamp"), [10, 0, 5], [], [], 0), 5);
		assert.equal(evaluateFuncToken(token("clamp"), [-10, 0, 5], [], [], 0), 0);
		assert.equal(evaluateFuncToken(token("clamp"), [3, 0, 5], [], [], 0), 3);
	});

	it("evaluates logic functions", () => {
		const token = (val) => ({
			type: "FUNC",
			value: val,
			id: 1,
			pos: 0,
		});

		assert.equal(evaluateFuncToken(token("if"), [1, 10, 20], [], [], 0), 10);
		assert.equal(evaluateFuncToken(token("if"), [0, 10, 20], [], [], 0), 20);

		assert.equal(
			evaluateFuncToken(token("coalesce"), [NaN, 5, 10], [], [], 0),
			5,
		);
		assert.equal(
			evaluateFuncToken(token("coalesce"), [NaN, NaN], [], [], 0),
			NaN,
		);
	});

	it("evaluates unary math functions", () => {
		const token = (val) => ({
			type: "FUNC",
			value: val,
			id: 1,
			pos: 0,
		});
		assert.equal(evaluateFuncToken(token("abs"), [-5], [], [], 0), 5);
		assert.equal(evaluateFuncToken(token("sin"), [0], [], [], 0), 0);
	});

	it("delegates aggregate functions", () => {
		const token = (val) => ({
			type: "FUNC",
			value: val,
			id: 1,
			pos: 0,
		});
		assert.equal(evaluateFuncToken(token("sum"), [1, 2, 3], [], [], 0), 6);
	});

	it("returns first argument for unknown function", () => {
		const token = (val) => ({
			type: "FUNC",
			value: val,
			id: 1,
			pos: 0,
		});
		assert.equal(
			evaluateFuncToken(token("unknown_func"), [42, 10], [], [], 0),
			42,
		);
	});
});

describe("evaluateBucketFunc", () => {
	it("returns first argument when context is missing", () => {
		const token = {
			type: "FUNC",
			value: "avgday",
			id: 1,
			pos: 0,
		};
		assert.equal(evaluateBucketFunc(token, 42, [], 0), 42);
	});

	it("evaluates bucket functions with context", () => {
		const tokenAvg = {
			type: "FUNC",
			value: "avgday",
			id: 1,
			pos: 0,
		};
		const tokenSum = {
			type: "FUNC",
			value: "sumday",
			id: 2,
			pos: 0,
		};
		const ctx = {
			groupSums: {},
			groupCounts: {},
			groupLastKey: {},
		};

		const ts = 1600000000000;
		const rowValues = [0, ts];

		assert.equal(evaluateBucketFunc(tokenAvg, 10, rowValues, 1, ctx), 10);
		assert.equal(evaluateBucketFunc(tokenAvg, 20, rowValues, 1, ctx), 15);

		assert.equal(evaluateBucketFunc(tokenSum, 10, rowValues, 1, ctx), 10);
		assert.equal(evaluateBucketFunc(tokenSum, 20, rowValues, 1, ctx), 30);
	});
});

describe("evaluateRolling", () => {
	it("returns first argument when context is missing", () => {
		const token = {
			type: "FUNC",
			value: "rolling",
			id: 1,
			pos: 0,
		};
		assert.equal(evaluateRolling(token, [42], [], 0), 42);
	});

	it("evaluates rolling function", () => {
		const token = {
			type: "FUNC",
			value: "rolling",
			id: 1,
			pos: 0,
			constN: 2,
		};
		const ctx = {
			queues: {},
			sums: {},
			counts: {},
		};

		assert.equal(evaluateRolling(token, [10], [], 0, ctx), 10);
		assert.equal(evaluateRolling(token, [20], [], 0, ctx), 15);
		assert.equal(evaluateRolling(token, [30], [], 0, ctx), 25);
	});

	it("evaluates rolling time function", () => {
		const token = {
			type: "FUNC",
			value: "rollingtime",
			id: 1,
			pos: 0,
			constN: 10,
		};
		const ctx = {
			timeQueues: {},
			timeSums: {},
		};

		const t1 = 1600000000000;
		const t2 = 1600000005000;
		const t3 = 1600000015000; // t3 = t1 + 15000. Both t1 and t2 <= t3 - 10000

		assert.equal(evaluateRolling(token, [10], [0, t1], 1, ctx), 10);
		assert.equal(evaluateRolling(token, [20], [0, t2], 1, ctx), 15);
		assert.equal(evaluateRolling(token, [30], [0, t3], 1, ctx), 30);
	});

	it("evaluates other rolling variants", () => {
		const ctx = {
			queues: {},
			sums: {},
			sumsSq: {},
			counts: {},
			stdEvictions: {},
		};

		assert.equal(
			evaluateRolling(
				{ type: "FUNC", value: "rollingmed", id: 2, pos: 0, constN: 3 },
				[10],
				[],
				0,
				ctx,
			),
			10,
		);
		assert.equal(
			evaluateRolling(
				{ type: "FUNC", value: "rollingmed", id: 2, pos: 0, constN: 3 },
				[20],
				[],
				0,
				ctx,
			),
			15,
		);
		assert.equal(
			evaluateRolling(
				{ type: "FUNC", value: "rollingmed", id: 2, pos: 0, constN: 3 },
				[30],
				[],
				0,
				ctx,
			),
			20,
		);

		assert.equal(
			evaluateRolling(
				{ type: "FUNC", value: "rollingmin", id: 3, pos: 0, constN: 3 },
				[10],
				[],
				0,
				ctx,
			),
			10,
		);
		assert.equal(
			evaluateRolling(
				{ type: "FUNC", value: "rollingmin", id: 3, pos: 0, constN: 3 },
				[5],
				[],
				0,
				ctx,
			),
			5,
		);

		assert.equal(
			evaluateRolling(
				{ type: "FUNC", value: "rollingmax", id: 4, pos: 0, constN: 3 },
				[10],
				[],
				0,
				ctx,
			),
			10,
		);
		assert.equal(
			evaluateRolling(
				{ type: "FUNC", value: "rollingmax", id: 4, pos: 0, constN: 3 },
				[20],
				[],
				0,
				ctx,
			),
			20,
		);

		assert.equal(
			evaluateRolling(
				{ type: "FUNC", value: "rollingstd", id: 5, pos: 0, constN: 3 },
				[10],
				[],
				0,
				ctx,
			),
			0,
		);
		near(
			evaluateRolling(
				{ type: "FUNC", value: "rollingstd", id: 5, pos: 0, constN: 3 },
				[20],
				[],
				0,
				ctx,
			),
			7.071,
		);

		// unknown rolling
		assert.equal(
			evaluateRolling(
				{ type: "FUNC", value: "rolling_unknown", id: 6, pos: 0 },
				[42],
				[],
				0,
				ctx,
			),
			42,
		);
	});
});

describe("evaluateRowRelative", () => {
	it("returns first argument when context is missing", () => {
		const token = {
			type: "FUNC",
			value: "lag",
			id: 1,
			pos: 0,
		};
		assert.equal(evaluateRowRelative(token, [42]), 42);
	});

	it("evaluates lag", () => {
		const token = {
			type: "FUNC",
			value: "lag",
			id: 1,
			pos: 0,
			constN: 1,
		};
		const ctx = { lagBuffers: {} };

		assert.equal(evaluateRowRelative(token, [10], ctx), NaN);
		assert.equal(evaluateRowRelative(token, [20], ctx), 10);
		assert.equal(evaluateRowRelative(token, [30], ctx), 20);
	});

	it("evaluates diff", () => {
		const token = {
			type: "FUNC",
			value: "diff",
			id: 2,
			pos: 0,
		};
		const ctx = { hasPrev: {}, prevVals: {} };

		assert.equal(evaluateRowRelative(token, [10], ctx), NaN);
		assert.equal(evaluateRowRelative(token, [25], ctx), 15);
		assert.equal(evaluateRowRelative(token, [20], ctx), -5);
	});

	it("evaluates cumsum, cumprod, cummax, cummin", () => {
		const ctx = { cumState: {}, cumHas: {} };

		assert.equal(
			evaluateRowRelative(
				{ type: "FUNC", value: "cumsum", id: 3, pos: 0 },
				[10],
				ctx,
			),
			10,
		);
		assert.equal(
			evaluateRowRelative(
				{ type: "FUNC", value: "cumsum", id: 3, pos: 0 },
				[20],
				ctx,
			),
			30,
		);

		assert.equal(
			evaluateRowRelative(
				{ type: "FUNC", value: "cumprod", id: 4, pos: 0 },
				[2],
				ctx,
			),
			2,
		);
		assert.equal(
			evaluateRowRelative(
				{ type: "FUNC", value: "cumprod", id: 4, pos: 0 },
				[3],
				ctx,
			),
			6,
		);

		assert.equal(
			evaluateRowRelative(
				{ type: "FUNC", value: "cummax", id: 5, pos: 0 },
				[10],
				ctx,
			),
			10,
		);
		assert.equal(
			evaluateRowRelative(
				{ type: "FUNC", value: "cummax", id: 5, pos: 0 },
				[5],
				ctx,
			),
			10,
		);
		assert.equal(
			evaluateRowRelative(
				{ type: "FUNC", value: "cummax", id: 5, pos: 0 },
				[20],
				ctx,
			),
			20,
		);

		assert.equal(
			evaluateRowRelative(
				{ type: "FUNC", value: "cummin", id: 6, pos: 0 },
				[10],
				ctx,
			),
			10,
		);
		assert.equal(
			evaluateRowRelative(
				{ type: "FUNC", value: "cummin", id: 6, pos: 0 },
				[15],
				ctx,
			),
			10,
		);
		assert.equal(
			evaluateRowRelative(
				{ type: "FUNC", value: "cummin", id: 6, pos: 0 },
				[5],
				ctx,
			),
			5,
		);

		// unknown func
		assert.equal(
			evaluateRowRelative(
				{ type: "FUNC", value: "unknown_cum", id: 7, pos: 0 },
				[42],
				ctx,
			),
			42,
		);
	});
});

describe("evaluateFuncToken stateful variants", () => {
	it("delegates filter function", () => {
		const token = (val) => ({
			type: "FUNC",
			value: val,
			id: 1,
			pos: 0,
		});
		const ctx = { filterState: {} };

		assert.equal(evaluateFuncToken(token("filter"), [10], [], [], 0, ctx), 10);
		// Without context, should return first argument
		assert.equal(evaluateFuncToken(token("filter"), [10], [], [], 0), 10);
	});

	it("delegates bucket functions", () => {
		const token = (val) => ({
			type: "FUNC",
			value: val,
			id: 1,
			pos: 0,
		});
		const ctx = {
			groupSums: {},
			groupCounts: {},
			groupLastKey: {},
		};
		assert.equal(
			evaluateFuncToken(token("avgday"), [10], [0, 1600000000000], [], 1, ctx),
			10,
		);
	});

	it("delegates rolling functions", () => {
		const token = (val) => ({
			type: "FUNC",
			value: val,
			id: 1,
			pos: 0,
			constN: 2,
		});
		const ctx = { queues: {}, sums: {}, counts: {} };
		assert.equal(evaluateFuncToken(token("rolling"), [10], [], [], 0, ctx), 10);
	});

	it("delegates row relative functions", () => {
		const token = (val) => ({
			type: "FUNC",
			value: val,
			id: 1,
			pos: 0,
			constN: 1,
		});
		const ctx = { lagBuffers: {} };
		assert.equal(evaluateFuncToken(token("lag"), [10], [], [], 0, ctx), NaN);
	});
});

describe("evaluateRowRelative fallback logic for lag", () => {
	it("uses args[1] if constN is not present", () => {
		const token = {
			type: "FUNC",
			value: "lag",
			id: 1,
			pos: 0,
		};
		const ctx = { lagBuffers: {} };
		assert.equal(evaluateRowRelative(token, [10, 2], ctx), NaN);
		assert.equal(evaluateRowRelative(token, [20, 2], ctx), NaN);
		assert.equal(evaluateRowRelative(token, [30, 2], ctx), 10);
	});
});

describe("evaluateRowRelative fallback logic for lag part 2", () => {
	it("uses 1 if neither constN nor args[1] is present", () => {
		const token = {
			type: "FUNC",
			value: "lag",
			id: 1,
			pos: 0,
		};
		const ctx = { lagBuffers: {} };
		assert.equal(evaluateRowRelative(token, [10], ctx), NaN);
		assert.equal(evaluateRowRelative(token, [20], ctx), 10);
	});
});

describe("evaluateFuncToken fallback logic", () => {
	it("returns a if not matched by any block", () => {
		const token = (val) => ({
			type: "FUNC",
			value: val,
			id: 1,
			pos: 0,
		});
		assert.equal(
			evaluateFuncToken(token("unknown_entirely"), [99], [], [], 0),
			99,
		);
	});
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { near } from "../../__tests__/assertions.js";

import {
	applyKeyboardPan,
	applyKeyboardZoom,
	axisStepForKey,
	releaseNavigationKeys,
	stepAxisTarget,
} from "../keyboard.js";

describe("applyKeyboardPan", () => {
	it("should return false when no matching keys are pressed", () => {
		const state = { xAxes: [], yAxes: [] };
		const keys = new Set(["a", "b"]);
		const targetXAxes = {};
		const targetYs = {};

		const result = applyKeyboardPan(state, keys, targetXAxes, targetYs);

		assert.equal(result, false);
	});

	it("should pan xAxes left and return true", () => {
		const state = {
			xAxes: [{ id: "x1", min: 0, max: 100 }],
			yAxes: [],
		};
		const keys = new Set(["ArrowLeft"]);
		const targetXAxes = {};
		const targetYs = {};

		const result = applyKeyboardPan(state, keys, targetXAxes, targetYs);

		assert.equal(result, true);
		near(targetXAxes.x1.min, -5);
		near(targetXAxes.x1.max, 95);
	});

	it("should pan xAxes right and return true", () => {
		const state = {
			xAxes: [{ id: "x1", min: 0, max: 100 }],
			yAxes: [],
		};
		const keys = new Set(["ArrowRight"]);
		const targetXAxes = {};
		const targetYs = {};

		const result = applyKeyboardPan(state, keys, targetXAxes, targetYs);

		assert.equal(result, true);
		near(targetXAxes.x1.min, 5);
		near(targetXAxes.x1.max, 105);
	});

	it("should pan yAxes up and return true", () => {
		const state = {
			xAxes: [],
			yAxes: [{ id: "y1", min: 0, max: 100 }],
		};
		const keys = new Set(["ArrowUp"]);
		const targetXAxes = {};
		const targetYs = {};

		const result = applyKeyboardPan(state, keys, targetXAxes, targetYs);

		assert.equal(result, true);
		near(targetYs.y1.min, 5);
		near(targetYs.y1.max, 105);
	});

	it("should pan yAxes down and return true", () => {
		const state = {
			xAxes: [],
			yAxes: [{ id: "y1", min: 0, max: 100 }],
		};
		const keys = new Set(["ArrowDown"]);
		const targetXAxes = {};
		const targetYs = {};

		const result = applyKeyboardPan(state, keys, targetXAxes, targetYs);

		assert.equal(result, true);
		near(targetYs.y1.min, -5);
		near(targetYs.y1.max, 95);
	});

	it("should use existing targetXAxes/targetYs if available", () => {
		const state = {
			xAxes: [{ id: "x1", min: 0, max: 100 }],
			yAxes: [{ id: "y1", min: 0, max: 100 }],
		};
		const keys = new Set(["ArrowRight", "ArrowUp"]);
		const targetXAxes = {
			x1: { min: 10, max: 110 },
		};
		const targetYs = {
			y1: { min: 10, max: 110 },
		};

		const result = applyKeyboardPan(state, keys, targetXAxes, targetYs);

		assert.equal(result, true);
		near(targetXAxes.x1.min, 15);
		near(targetXAxes.x1.max, 115);
		near(targetYs.y1.min, 15);
		near(targetYs.y1.max, 115);
	});

	it("should pan diagonally when two non-conflicting keys are pressed", () => {
		const state = {
			xAxes: [{ id: "x1", min: 0, max: 100 }],
			yAxes: [{ id: "y1", min: 0, max: 100 }],
		};
		const keys = new Set(["ArrowLeft", "ArrowUp"]);
		const targetXAxes = {};
		const targetYs = {};

		const result = applyKeyboardPan(state, keys, targetXAxes, targetYs);

		assert.equal(result, true);
		near(targetXAxes.x1.min, -5);
		near(targetXAxes.x1.max, 95);
		near(targetYs.y1.min, 5);
		near(targetYs.y1.max, 105);
	});

	it("should handle conflicting x-axis keys (ArrowLeft + ArrowRight) by prioritizing right (1)", () => {
		const state = {
			xAxes: [{ id: "x1", min: 0, max: 100 }],
			yAxes: [],
		};
		const keys = new Set(["ArrowLeft", "ArrowRight"]);
		const targetXAxes = {};
		const targetYs = {};

		const result = applyKeyboardPan(state, keys, targetXAxes, targetYs);

		assert.equal(result, true);
		near(targetXAxes.x1.min, 5);
		near(targetXAxes.x1.max, 105);
	});

	it("should handle conflicting y-axis keys (ArrowUp + ArrowDown) by prioritizing up (1)", () => {
		const state = {
			xAxes: [],
			yAxes: [{ id: "y1", min: 0, max: 100 }],
		};
		const keys = new Set(["ArrowUp", "ArrowDown"]);
		const targetXAxes = {};
		const targetYs = {};

		const result = applyKeyboardPan(state, keys, targetXAxes, targetYs);

		assert.equal(result, true);
		near(targetYs.y1.min, 5);
		near(targetYs.y1.max, 105);
	});
});

describe("applyKeyboardZoom", () => {
	it("should return false when no matching keys are pressed", () => {
		const state = { xAxes: [], yAxes: [] };
		const keys = new Set(["a", "b"]);
		const targetXAxes = {};
		const targetYs = {};

		const result = applyKeyboardZoom(state, keys, targetXAxes, targetYs);

		assert.equal(result, false);
	});

	it("should zoom in (+/i) for both axes and return true", () => {
		const state = {
			xAxes: [{ id: "x1", min: 0, max: 100 }],
			yAxes: [{ id: "y1", min: 0, max: 100 }],
		};
		const keys = new Set(["+"]);
		const targetXAxes = {};
		const targetYs = {};

		const result = applyKeyboardZoom(state, keys, targetXAxes, targetYs);

		assert.equal(result, true);
		near(targetXAxes.x1.min, 7.5);
		near(targetXAxes.x1.max, 92.5);
		near(targetYs.y1.min, 7.5);
		near(targetYs.y1.max, 92.5);
	});

	it("should zoom out (-/_) for both axes and return true", () => {
		const state = {
			xAxes: [{ id: "x1", min: 0, max: 100 }],
			yAxes: [{ id: "y1", min: 0, max: 100 }],
		};
		const keys = new Set(["-"]);
		const targetXAxes = {};
		const targetYs = {};

		const result = applyKeyboardZoom(state, keys, targetXAxes, targetYs);

		assert.equal(result, true);
		near(targetXAxes.x1.min, -7.5);
		near(targetXAxes.x1.max, 107.5);
		near(targetYs.y1.min, -7.5);
		near(targetYs.y1.max, 107.5);
	});

	it("should zoom only xAxes when Control is pressed", () => {
		const state = {
			xAxes: [{ id: "x1", min: 0, max: 100 }],
			yAxes: [{ id: "y1", min: 0, max: 100 }],
		};
		const keys = new Set(["+", "Control"]);
		const targetXAxes = {};
		const targetYs = {};

		const result = applyKeyboardZoom(state, keys, targetXAxes, targetYs);

		assert.equal(result, true);
		near(targetXAxes.x1.min, 7.5);
		near(targetXAxes.x1.max, 92.5);
		assert.equal(targetYs.y1, undefined);
	});

	it("should zoom in using = for both axes", () => {
		const state = {
			xAxes: [{ id: "x1", min: 0, max: 100 }],
			yAxes: [{ id: "y1", min: 0, max: 100 }],
		};
		const keys = new Set(["="]);
		const targetXAxes = {};
		const targetYs = {};

		const result = applyKeyboardZoom(state, keys, targetXAxes, targetYs);

		assert.equal(result, true);
		near(targetXAxes.x1.min, 7.5);
		near(targetXAxes.x1.max, 92.5);
		near(targetYs.y1.min, 7.5);
		near(targetYs.y1.max, 92.5);
	});

	it("should zoom out using _ for both axes", () => {
		const state = {
			xAxes: [{ id: "x1", min: 0, max: 100 }],
			yAxes: [{ id: "y1", min: 0, max: 100 }],
		};
		const keys = new Set(["_"]);
		const targetXAxes = {};
		const targetYs = {};

		const result = applyKeyboardZoom(state, keys, targetXAxes, targetYs);

		assert.equal(result, true);
		near(targetXAxes.x1.min, -7.5);
		near(targetXAxes.x1.max, 107.5);
		near(targetYs.y1.min, -7.5);
		near(targetYs.y1.max, 107.5);
	});

	it("should use existing targetXAxes/targetYs if available", () => {
		const state = {
			xAxes: [{ id: "x1", min: 0, max: 100 }],
			yAxes: [{ id: "y1", min: 0, max: 100 }],
		};
		const keys = new Set(["+"]);
		const targetXAxes = {
			x1: { min: 10, max: 110 },
		};
		const targetYs = {
			y1: { min: 10, max: 110 },
		};

		const result = applyKeyboardZoom(state, keys, targetXAxes, targetYs);

		assert.equal(result, true);
		near(targetXAxes.x1.min, 17.5);
		near(targetXAxes.x1.max, 102.5);
		near(targetYs.y1.min, 17.5);
		near(targetYs.y1.max, 102.5);
	});

	it("zooms on = and _ as well as + and -", () => {
		const state = {
			xAxes: [{ id: "x1", min: 0, max: 100 }],
			yAxes: [],
		};
		const zoomIn = {};
		applyKeyboardZoom(state, new Set(["="]), zoomIn, {});
		assert.deepEqual(zoomIn.x1, { min: 7.5, max: 92.5 });
		const zoomOut = {};
		applyKeyboardZoom(state, new Set(["_"]), zoomOut, {});
		near(zoomOut.x1.min, -7.5);
	});
});

describe("stepAxisTarget", () => {
	const axis = { id: "a", min: 0, max: 100 };

	it("pans one axis by 5% of its range in either direction", () => {
		const targets = {};
		stepAxisTarget(targets, axis, "pan+");
		assert.deepEqual(targets.a, { min: 5, max: 105 });
		stepAxisTarget(targets, axis, "pan-");
		stepAxisTarget(targets, axis, "pan-");
		near(targets.a.min, -5);
		near(targets.a.max, 95);
	});

	it("zooms about the centre of the pending target", () => {
		const targets = { a: { min: 10, max: 110 } };
		stepAxisTarget(targets, axis, "zoom-in");
		near(targets.a.min, 17.5);
		near(targets.a.max, 102.5);
		stepAxisTarget(targets, axis, "zoom-out");
		near(targets.a.max - targets.a.min, 85 * 1.15);
	});

	it("leaves other axes' targets alone", () => {
		const other = { min: 1, max: 2 };
		const targets = { other };
		stepAxisTarget(targets, axis, "pan+");
		assert.equal(targets.other, other);
	});
});

describe("axisStepForKey", () => {
	it("maps only the axis' own arrow pair to pans", () => {
		assert.equal(axisStepForKey("ArrowRight", "x"), "pan+");
		assert.equal(axisStepForKey("ArrowLeft", "x"), "pan-");
		assert.equal(axisStepForKey("ArrowUp", "x"), null);
		assert.equal(axisStepForKey("ArrowUp", "y"), "pan+");
		assert.equal(axisStepForKey("ArrowDown", "y"), "pan-");
		assert.equal(axisStepForKey("ArrowLeft", "y"), null);
	});

	it("maps +/= and -/_ to zoom on either kind", () => {
		for (const kind of ["x", "y"]) {
			assert.equal(axisStepForKey("+", kind), "zoom-in");
			assert.equal(axisStepForKey("=", kind), "zoom-in");
			assert.equal(axisStepForKey("-", kind), "zoom-out");
			assert.equal(axisStepForKey("_", kind), "zoom-out");
		}
		assert.equal(axisStepForKey("a", "x"), null);
	});
});

describe("releaseNavigationKeys", () => {
	it("drops pan/zoom keys but keeps modifiers and unrelated keys", () => {
		const keys = new Set(["ArrowLeft", "ArrowUp", "+", "_", "Control", "c"]);
		releaseNavigationKeys(keys);
		assert.deepEqual([...keys].sort(), ["Control", "c"]);
	});

	it("turns a held key into exactly one step per press", () => {
		const state = {
			xAxes: [{ id: "x1", min: 0, max: 100 }],
			yAxes: [],
		};
		const keys = new Set(["ArrowRight"]);
		const targets = {};
		// Two rAF frames with the key still physically held.
		for (let frame = 0; frame < 2; frame++) {
			if (applyKeyboardPan(state, keys, targets, {})) {
				releaseNavigationKeys(keys);
			}
		}
		assert.deepEqual(targets.x1, { min: 5, max: 105 });
	});
});

describe("stepAxisTarget on a log axis", () => {
	it("pans and zooms in log10 space", () => {
		const targets = {};
		const axis = { id: "a", min: 1, max: 1000, scale: "log" };
		stepAxisTarget(targets, axis, "pan+");
		// 5% of 3 decades.
		near(Math.log10(targets.a.min), 0.15);
		near(Math.log10(targets.a.max), 3.15);
		stepAxisTarget(targets, axis, "zoom-out");
		assert.ok(targets.a.min > 0);
		// Zoom keeps the geometric centre.
		near(Math.log10(targets.a.min) + Math.log10(targets.a.max), 3.3);
	});
});

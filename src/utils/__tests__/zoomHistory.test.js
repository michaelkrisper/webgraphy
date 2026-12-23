import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createZoomHistory, restoreTargets } from "../zoomHistory.js";

const view = (xMin, xMax, yScale) => ({
	xAxes: [{ id: "axis-1", min: xMin, max: xMax }],
	yAxes: [{ id: "axis-1", min: 1, max: 100, scale: yScale }],
});

describe("createZoomHistory", () => {
	it("goes back and forward through recorded viewports", () => {
		const h = createZoomHistory(50, 500);
		const a = view(0, 10);
		const b = view(2, 8);
		const c = view(4, 6);
		h.record(a, 0);
		h.record(b, 1000);
		assert.equal(h.back(c), b);
		assert.equal(h.back(b), a);
		assert.equal(h.back(a), undefined);
		assert.equal(h.forward(a), b);
		assert.equal(h.forward(b), c);
		assert.equal(h.forward(c), undefined);
		assert.equal(h.canBack, true);
		assert.equal(h.canForward, false);
	});

	it("is bounded: the oldest entries fall off", () => {
		const h = createZoomHistory(3, 0);
		const views = [0, 1, 2, 3, 4].map((i) => view(i, i + 10));
		views.forEach((v, i) => {
			h.record(v, i * 10);
		});
		const cur = view(99, 100);
		assert.equal(h.back(cur), views[4]);
		assert.equal(h.back(cur), views[3]);
		assert.equal(h.back(cur), views[2]);
		assert.equal(h.back(cur), undefined);
	});

	it("coalesces settles in quick succession into the oldest viewport", () => {
		const h = createZoomHistory(50, 500);
		const a = view(0, 10);
		assert.equal(h.record(a, 0), true);
		// A held arrow key settles every frame; the window slides along.
		assert.equal(h.record(view(1, 11), 16), false);
		assert.equal(h.record(view(2, 12), 400), false);
		assert.equal(h.record(view(3, 13), 800), false);
		// A pause starts a new step.
		const later = view(4, 14);
		assert.equal(h.record(later, 1400), true);
		const cur = view(5, 15);
		assert.equal(h.back(cur), later);
		assert.equal(h.back(later), a);
		assert.equal(h.canBack, false);
	});

	it("clears the forward stack when a new viewport is recorded", () => {
		const h = createZoomHistory(50, 500);
		const a = view(0, 10);
		const b = view(2, 8);
		h.record(a, 0);
		h.back(b);
		assert.equal(h.canForward, true);
		h.record(a, 5000);
		assert.equal(h.canForward, false);
		assert.equal(h.forward(view(0, 1)), undefined);
	});

	it("does not merge the first change after a back into an older step", () => {
		const h = createZoomHistory(50, 500);
		h.record(view(0, 10), 0);
		h.record(view(1, 10), 1000);
		h.back(view(2, 10));
		// Within the window of the last record, but navigation broke the run.
		assert.equal(h.record(view(1, 10), 1100), true);
	});

	it("clear() empties both stacks", () => {
		const h = createZoomHistory();
		h.record(view(0, 10), 0);
		h.back(view(1, 2));
		h.clear();
		assert.equal(h.canBack, false);
		assert.equal(h.canForward, false);
	});
});

describe("restoreTargets", () => {
	it("points the targets at the snapshot and reports what moves", () => {
		const tx = { "axis-1": { min: 4, max: 6 } };
		const ty = {};
		const dest = restoreTargets(view(0, 10), view(4, 6), tx, ty);
		assert.deepEqual(tx["axis-1"], { min: 0, max: 10 });
		assert.deepEqual(dest, {
			x: { "axis-1": { min: 0, max: 10 } },
			y: {},
			changed: true,
		});
	});

	it("reports no change when already there", () => {
		const tx = {};
		const ty = {};
		assert.equal(restoreTargets(view(0, 10), view(0, 10), tx, ty).changed, false);
		assert.deepEqual(tx, {});
	});

	it("leaves an axis alone whose scale changed since the snapshot", () => {
		const ty = {};
		const saved = {
			xAxes: [],
			yAxes: [{ id: "axis-1", min: -5, max: 5 }],
		};
		const current = {
			xAxes: [],
			yAxes: [{ id: "axis-1", min: 1, max: 10, scale: "log" }],
		};
		assert.equal(restoreTargets(saved, current, {}, ty).changed, false);
		assert.deepEqual(ty, {});
	});

	it("restores a log axis only to a positive range", () => {
		const ty = {};
		const log = (min, max) => ({
			xAxes: [],
			yAxes: [{ id: "axis-1", min, max, scale: "log" }],
		});
		assert.equal(restoreTargets(log(0, 10), log(1, 10), {}, ty).changed, false);
		assert.equal(restoreTargets(log(0.01, 10), log(1, 10), {}, ty).changed, true);
		assert.deepEqual(ty["axis-1"], { min: 0.01, max: 10 });
	});

	it("skips axes the snapshot does not know", () => {
		const tx = {};
		const current = {
			xAxes: [
				{ id: "axis-1", min: 0, max: 1 },
				{ id: "axis-2", min: 0, max: 1 },
			],
			yAxes: [],
		};
		restoreTargets(view(5, 6), current, tx, {});
		assert.deepEqual(Object.keys(tx), ["axis-1"]);
	});
});

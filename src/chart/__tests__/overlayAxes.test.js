import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
	applyOverlayContext,
	estimateOverlayVertexCount,
	updateOverlayAxes,
} from "../overlayAxes.js";

const BASE_VERTEX_COUNT = 12 + 12 + 32;

function makeScratch() {
	return { xAxes: [], yAxes: [] };
}

function makeNumericX(id, ticks, showGrid = false) {
	return {
		id,
		min: 0,
		max: 100,
		showGrid,
		title: id,
		color: "#000",
		ticks: { result: ticks, step: 10, precision: 0, isXDate: false },
	};
}

function makeDateX(id, timestamps, showGrid = false) {
	return {
		id,
		min: 0,
		max: 100,
		showGrid,
		title: id,
		color: "#000",
		ticks: {
			result: timestamps.map((t) => ({ timestamp: t, label: String(t) })),
			isXDate: true,
			secondaryLabels: [],
		},
	};
}

function makeY(id, ticks, position = "left", showGrid = false) {
	return {
		id,
		name: id,
		min: 0,
		max: 100,
		color: "#000",
		position,
		showGrid,
		ticks,
		precision: 0,
		actualStep: 10,
	};
}

describe("updateOverlayAxes", () => {
	it("yields empty arrays and the baseline vertex count for empty input", () => {
		const scratch = makeScratch();
		updateOverlayAxes(scratch, [], []);
		assert.deepEqual(scratch.xAxes, []);
		assert.deepEqual(scratch.yAxes, []);
		assert.equal(scratch.estVertexCount, BASE_VERTEX_COUNT);
	});

	it("copies numeric x ticks verbatim and accounts for them in the vertex estimate", () => {
		const scratch = makeScratch();
		const xLayout = [makeNumericX("X", [0, 10, 20])];
		updateOverlayAxes(scratch, xLayout, []);

		assert.equal(scratch.xAxes.length, 1);
		assert.partialDeepStrictEqual(scratch.xAxes[0], {
			id: "X",
			min: 0,
			max: 100,
			showGrid: false,
			ticks: [0, 10, 20],
		});
		// (3 + 1) * 4 + 6 = 22; no grid contribution
		assert.equal(scratch.estVertexCount, BASE_VERTEX_COUNT + 22);
	});

	it("flattens date ticks to their timestamps", () => {
		const scratch = makeScratch();
		updateOverlayAxes(scratch, [makeDateX("X", [1700, 1800, 1900])], []);
		assert.deepEqual(scratch.xAxes[0].ticks, [1700, 1800, 1900]);
	});

	it("adds the grid contribution only for the first x-axis", () => {
		const scratch = makeScratch();
		const a = makeNumericX("A", [0, 1, 2], true); // grid contributes
		const b = makeNumericX("B", [0, 1, 2], true); // grid ignored (i !== 0)
		updateOverlayAxes(scratch, [a, b], []);
		// per axis: (3+1)*4+6 = 22; grid on first only: 3*4 = 12
		assert.equal(scratch.estVertexCount, BASE_VERTEX_COUNT + 22 + 22 + 12);
	});

	it("copies y-axis entries including position and aliases the ticks array", () => {
		const scratch = makeScratch();
		const yTicks = [0, 50, 100];
		const yLayout = [makeY("Y", yTicks, "right")];
		updateOverlayAxes(scratch, [], yLayout);

		assert.equal(scratch.yAxes.length, 1);
		assert.partialDeepStrictEqual(scratch.yAxes[0], {
			id: "Y",
			min: 0,
			max: 100,
			showGrid: false,
			position: "right",
			ticks: [0, 50, 100],
		});
		// in-place reuse: y entry's ticks should reference the source array
		assert.equal(scratch.yAxes[0].ticks, yTicks);
	});

	it("adds y-axis grid contribution for every gridded axis", () => {
		const scratch = makeScratch();
		const yLayout = [
			makeY("Y1", [0, 50, 100], "left", true), // grid on
			makeY("Y2", [0, 25, 50, 75, 100], "right", false), // grid off
		];
		updateOverlayAxes(scratch, [], yLayout);
		// Y1: (3+1)*4+6 + 3*4 = 22 + 12 = 34
		// Y2: (5+1)*4+6 + 0    = 30
		assert.equal(scratch.estVertexCount, BASE_VERTEX_COUNT + 34 + 30);
	});

	it("reuses existing scratch entries in place across calls", () => {
		const scratch = makeScratch();
		updateOverlayAxes(
			scratch,
			[makeNumericX("X", [0, 10])],
			[makeY("Y", [0, 50])],
		);
		const xEntryFirstCall = scratch.xAxes[0];
		const yEntryFirstCall = scratch.yAxes[0];

		updateOverlayAxes(
			scratch,
			[makeNumericX("X", [5, 15, 25])], // new ticks
			[makeY("Y", [10, 60], "right")], // new ticks + position
		);

		// Same object identities — entries mutated, not replaced.
		assert.equal(scratch.xAxes[0], xEntryFirstCall);
		assert.equal(scratch.yAxes[0], yEntryFirstCall);
		// Fields updated in place.
		assert.deepEqual(scratch.xAxes[0].ticks, [5, 15, 25]);
		assert.equal(scratch.yAxes[0].position, "right");
	});

	it("shrinks scratch arrays when fewer axes are passed", () => {
		const scratch = makeScratch();
		updateOverlayAxes(
			scratch,
			[makeNumericX("A", [0]), makeNumericX("B", [0])],
			[makeY("Y1", [0]), makeY("Y2", [0])],
		);
		assert.equal(scratch.xAxes.length, 2);
		assert.equal(scratch.yAxes.length, 2);

		updateOverlayAxes(scratch, [makeNumericX("A", [0])], []);
		assert.equal(scratch.xAxes.length, 1);
		assert.equal(scratch.yAxes.length, 0);
	});
});

describe("estimateOverlayVertexCount", () => {
	it("returns the baseline vertex count for no axes", () => {
		assert.equal(estimateOverlayVertexCount([], []), BASE_VERTEX_COUNT);
	});

	it("adds (ticks + 1) * 4 + 6 per x-axis", () => {
		const x = { ticks: { length: 3 }, showGrid: false };
		// (3 + 1) * 4 + 6 = 22
		assert.equal(estimateOverlayVertexCount([x], []), BASE_VERTEX_COUNT + 22);
	});

	it("adds first-x grid contribution only once", () => {
		const a = { ticks: { length: 3 }, showGrid: true };
		const b = { ticks: { length: 3 }, showGrid: true };
		// per axis 22 each, first-x grid 3*4 = 12, total 22 + 22 + 12
		assert.equal(
			estimateOverlayVertexCount([a, b], []),
			BASE_VERTEX_COUNT + 22 + 22 + 12,
		);
	});

	it("adds per-axis grid for every gridded y-axis", () => {
		const y1 = { ticks: { length: 3 }, showGrid: true };
		const y2 = { ticks: { length: 5 }, showGrid: false };
		// y1: 22 + 12 = 34, y2: (5+1)*4+6 = 30
		assert.equal(
			estimateOverlayVertexCount([], [y1, y2]),
			BASE_VERTEX_COUNT + 34 + 30,
		);
	});

	it("matches updateOverlayAxes' computed est for the same inputs", () => {
		const scratch = makeScratch();
		const xLayout = [makeNumericX("X", [0, 5, 10], true)];
		const yLayout = [makeY("Y", [0, 50, 100], "left", true)];
		updateOverlayAxes(scratch, xLayout, yLayout);
		assert.equal(
			scratch.estVertexCount,
			estimateOverlayVertexCount(scratch.xAxes, scratch.yAxes),
		);
	});
});

describe("applyOverlayContext", () => {
	it("copies every context field onto the scratch object", () => {
		const scratch = {
			xAxesMetrics: [],
			axisLayout: {},
			leftOffsets: {},
			rightOffsets: {},
			axisColor: "",
			zeroLineColor: "",
			gridColor: "",
			plotBg: "",
		};
		const xAxesMetrics = [{ id: "X", cumulativeOffset: 0, height: 30 }];
		const axisLayout = { Y: { total: 40, label: 20 } };
		const leftOffsets = { Y: 0 };
		const rightOffsets = {};
		applyOverlayContext(scratch, {
			xAxesMetrics,
			axisLayout,
			leftOffsets,
			rightOffsets,
			axisColor: "#111",
			zeroLineColor: "#222",
			gridColor: "#333",
			plotBg: "#444",
		});
		assert.equal(scratch.xAxesMetrics, xAxesMetrics);
		assert.equal(scratch.axisLayout, axisLayout);
		assert.equal(scratch.leftOffsets, leftOffsets);
		assert.equal(scratch.rightOffsets, rightOffsets);
		assert.equal(scratch.axisColor, "#111");
		assert.equal(scratch.zeroLineColor, "#222");
		assert.equal(scratch.gridColor, "#333");
		assert.equal(scratch.plotBg, "#444");
	});

	it("replaces previous context references on subsequent calls", () => {
		const scratch = {
			xAxesMetrics: [{ id: "OLD", cumulativeOffset: 0, height: 0 }],
			axisLayout: { OLD: { total: 1, label: 1 } },
			leftOffsets: { OLD: 9 },
			rightOffsets: { OLD: 9 },
			axisColor: "#OLD",
			zeroLineColor: "#OLD",
			gridColor: "#OLD",
			plotBg: "#OLD",
		};
		applyOverlayContext(scratch, {
			xAxesMetrics: [],
			axisLayout: {},
			leftOffsets: {},
			rightOffsets: {},
			axisColor: "#aaa",
			zeroLineColor: "#bbb",
			gridColor: "#ccc",
			plotBg: "#ddd",
		});
		assert.deepEqual(scratch.xAxesMetrics, []);
		assert.deepEqual(scratch.axisLayout, {});
		assert.equal(scratch.axisColor, "#aaa");
	});
});

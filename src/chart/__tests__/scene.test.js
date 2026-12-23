import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { near } from "../../__tests__/assertions.js";
import { THEMES } from "../../themes.js";
import { setDisplayLocale } from "../../utils/displayFormat.js";
import { axisTicks, buildScene } from "../scene.js";

const theme = {
	...THEMES.light,
	gridColor: "grid",
	axisColor: "axis",
	zeroLineColor: "zero",
	labelColor: "text",
	secLabelBg: "box",
};
/** Wider than real digits, so that what fits here fits in any font. */
const measure = (text, size, bold) => text.length * size * (bold ? 0.68 : 0.62);

const NUMBER_ROW = { top: 0, height: 50, tickY: 26, periodY: 0, titleY: 40 };
const DATE_ROW = { top: 0, height: 70, tickY: 22, periodY: 38, titleY: 60 };

/** A plot of 1000 × 500 px whose upper left corner is at (100, 20). */
function scene({ x = [], y = [] }) {
	return buildScene(
		{
			width: 1200,
			height: 620,
			padding: { left: 100, top: 20, right: 100, bottom: 100 },
			theme,
			xAxes: x.map((axis, i) => ({
				id: `axis-${i + 1}`,
				xMode: "numeric",
				showGrid: true,
				title: { text: `x${i + 1}`, color: "red" },
				row: NUMBER_ROW,
				...axis,
			})),
			yAxes: y.map((axis, i) => ({
				id: `axis-${i + 1}`,
				isLeft: true,
				showGrid: true,
				title: [{ text: `y${i + 1}`, color: "red" }],
				strip: { left: 50, width: 50 },
				...axis,
			})),
		},
		x.map(({ range }, i) => ({ id: `axis-${i + 1}`, ...range })),
		y.map(({ range }, i) => ({ id: `axis-${i + 1}`, ...range })),
		measure,
	);
}

const shape = ({ shapes }, color, { filled = false, opacity = 1 } = {}) => {
	const { points } = shapes.find(
		(s) => s.color === color && s.filled === filled && s.opacity === opacity,
	) ?? { points: [] };
	const corners = filled ? 6 : 4;
	return Array.from({ length: points.length / corners }, (_, i) =>
		points.slice(i * corners, (i + 1) * corners),
	);
};
const text = ({ parts }) => parts.map((part) => part.text).join("");
const labels = ({ labels }, size) => labels.filter((l) => l.size === size);
const PERIOD = 10;

describe("axisTicks", () => {
	const ticks = (range, axis = {}) =>
		axisTicks(range, axis, 600, 60).major.map(({ at, label }) => [at, label]);

	it("are round numbers within the range", () => {
		assert.deepEqual(ticks({ min: 0.5, max: 4.2 }), [
			[0.5, "0.5"],
			[1, "1.0"],
			[1.5, "1.5"],
			[2, "2.0"],
			[2.5, "2.5"],
			[3, "3.0"],
			[3.5, "3.5"],
			[4, "4.0"],
		]);
	});

	it("are missing without a range or room", () => {
		assert.deepEqual(ticks({ min: 1, max: 1 }), []);
		assert.deepEqual(axisTicks({ min: 0, max: 1 }, {}, 0, 60).major, []);
	});

	it("are powers of ten on a log axis, with others between", () => {
		const range = { min: 1, max: 1e6, scale: "log" };
		const { major, minor } = axisTicks(range, {}, 600, 60);
		assert.deepEqual(
			major.map(({ label }) => label),
			["1", "10", "100", "1000", "10⁴", "10⁵", "10⁶"],
		);
		assert.ok(minor.includes(20) && minor.every((at) => at > 1 && at < 1e6));
	});

	it("are the names on an axis of names", () => {
		const categoryLabels = ["a", "b", "c", "d"];
		assert.deepEqual(ticks({ min: -2, max: 1.5 }, { categoryLabels }), [
			[0, "a"],
			[1, "b"],
		]);
		assert.deepEqual(
			ticks(
				{ min: 15, max: 99, scale: "log" },
				{ categoryLabels, categoryTicks: [10, 20, 30, 40] },
			),
			[
				[20, "b"],
				[30, "c"],
				[40, "d"],
			],
		);
	});
});

describe("buildScene", () => {
	it("draws grid lines and ticks at the same places", () => {
		const s = scene({
			x: [{ range: { min: 1, max: 11 } }],
			y: [{ range: { min: 10, max: 60 } }],
		});
		const grid = shape(s, "grid");
		const vertical = grid.filter(([x1, , x2]) => x1 === x2);
		assert.deepEqual(
			vertical.map(([x]) => Math.round(x)),
			Array.from({ length: 21 }, (_, i) => 100 + i * 50),
		);
		assert.deepEqual(vertical[0], [100, 20, 100, 520]);
		assert.ok(grid.some((line) => `${line}` === "100,520,1100,520"));
		const axes = shape(s, "axis").map(String);
		assert.ok(axes.includes("200,520,200,526"));
		assert.ok(axes.includes("100,520,95,520"));
		const [first] = labels(s, 9);
		assert.deepEqual(
			[text(first), first.x, first.y, first.align],
			["1.0", 100, 546, "center"],
		);
		const low = labels(s, 9).find((l) => text(l) === "10" && l.x < 100);
		assert.deepEqual(
			[low.x, low.y, low.align, low.baseline],
			[93, 520, "right", "middle"],
		);
	});

	it("draws the grid of the first x axis and of every y axis that has one", () => {
		const range = { min: 1, max: 2 };
		const count = (axes) => shape(scene(axes), "grid").length;
		const one = count({ x: [{ range }] });
		assert.ok(one > 0);
		assert.equal(count({ x: [{ range }, { range }] }), one);
		assert.equal(count({ x: [{ range, showGrid: false }, { range }] }), 0);
		const y = count({ y: [{ range }] });
		assert.equal(count({ y: [{ range }, { range }] }), 2 * y);
		assert.equal(count({ y: [{ range }, { range, showGrid: false }] }), y);
	});

	it("draws a lighter grid between the powers of ten", () => {
		const range = { min: 1, max: 1000, scale: "log" };
		const s = scene({ x: [{ range }], y: [{ range }] });
		const minor = shape(s, "grid", { opacity: 0.4 });
		assert.ok(minor.some(([x1, , x2]) => x1 === x2));
		assert.ok(minor.some(([, y1, , y2]) => y1 === y2));
		const [, two] = shape(s, "grid").filter(([x1, , x2]) => x1 === x2);
		near(two[0], 100 + (Math.log10(2) * 1000) / 3);
	});

	it("marks zero where an axis crosses it", () => {
		const across = { min: -1, max: 3 };
		const zero = (axes) => shape(scene(axes), "zero").length;
		const s = scene({ x: [{ range: across }], y: [{ range: across }] });
		assert.deepEqual(shape(s, "zero"), [
			[350, 520, 350, 12],
			[100, 395, 1108, 395],
		]);
		assert.deepEqual(shape(s, "zero", { filled: true }), [
			[350, 12, 347, 18, 353, 18],
			[1108, 395, 1102, 392, 1102, 398],
		]);
		assert.equal(zero({ y: [{ range: { min: 1, max: 3 } }] }), 0);
		assert.equal(zero({ y: [{ range: across, showGrid: false }] }), 0);
		assert.equal(zero({ y: [{ range: across, categoryLabels: ["a"] }] }), 0);
		assert.equal(
			zero({ x: [{ range: { min: 1, max: 2 } }, { range: across }] }),
			0,
		);
	});

	it("draws axes on both sides, with titles and arrows", () => {
		const range = { min: 0, max: 1 };
		const s = scene({
			y: [{ range }, { range, isLeft: false, strip: { left: 1100, width: 60 } }],
		});
		const spines = shape(s, "axis").map(String);
		assert.ok(spines.includes("100,520,100,12"));
		assert.ok(spines.includes("1100,520,1100,12"));
		assert.ok(spines.includes("1100,20,1105,20"));
		assert.equal(shape(s, "axis", { filled: true }).length, 2);
		assert.deepEqual(
			labels(s, 12).map(({ x, y, turn }) => [x, y, turn]),
			[
				[57.5, 270, -1],
				[1152.5, 270, 1],
			],
		);
	});

	it("cuts a title where the axis ends", () => {
		const names = ["A".repeat(30), " / ", "B".repeat(50), " / ", "C"];
		const s = scene({
			y: [{ title: names.map((text) => ({ text, color: text[0] })) }],
		});
		const [{ parts }] = labels(s, 12);
		assert.deepEqual(
			parts.map((part) => part.color),
			["A", " ", "B"],
		);
		assert.match(parts[2].text, /^B+…$/);
		assert.ok(measure(text({ parts }), 12, true) <= 500);
	});

	it("draws a frame and axes even without ranges", () => {
		const s = buildScene(
			{
				width: 300,
				height: 200,
				padding: { left: 20, top: 20, right: 20, bottom: 60 },
				theme,
				xAxes: [
					{
						id: "axis-1",
						title: { text: "x", color: "red" },
						row: NUMBER_ROW,
					},
				],
				yAxes: [],
			},
			[],
			[],
			measure,
		);
		assert.deepEqual(
			s.shapes.map((one) => one.color),
			["axis", "axis"],
		);
		assert.deepEqual(s.labels.map(text), ["x"]);
	});
});

describe("the periods below a date axis", () => {
	// The reported cases were in German.
	before(() => setDisplayLocale("de-DE"));
	after(() => setDisplayLocale("en-US"));

	const ts = (...date) => new Date(...date).getTime() / 1000;
	const dates = (min, max, row = DATE_ROW) => ({
		xMode: "date",
		row,
		range: { min, max },
	});
	const periods = (min, max) =>
		labels(scene({ x: [dates(min, max)] }), PERIOD).map(text);

	/** Labels whose boxes touch. */
	function collisions(s) {
		const boxes = s.labels.map((l) => {
			const width = measure(text(l), l.size, l.bold);
			const left = l.align === "center" ? l.x - width / 2 : l.x;
			return [left, l.y - 0.8 * l.size, left + width, l.y + 0.25 * l.size];
		});
		return boxes.flatMap((a, i) =>
			boxes
				.slice(i + 1)
				.filter((b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]),
		);
	}

	it("have a box, and a mark where they begin", () => {
		const s = scene({ x: [dates(ts(2025, 11, 10), ts(2026, 0, 20))] });
		assert.deepEqual(labels(s, PERIOD).map(text).sort(), ["01/2026", "12/2025"]);
		const january = labels(s, PERIOD).find((l) => text(l) === "01/2026");
		const [mark, ...others] = shape(s, "text", { filled: true });
		assert.equal(others.length, 1);
		near(mark[0], january.x - 6);
		assert.equal(shape(s, "box", { filled: true }).length, 4);
	});

	it("leave out the one under way if the next begins right after", () => {
		assert.deepEqual(periods(ts(2025, 11, 31, 18), ts(2026, 0, 8, 6)), [
			"01/2026",
		]);
		assert.deepEqual(periods(ts(2025, 1, 1), ts(2025, 1, 1, 0, 33)), [
			"01.02.2025",
		]);
	});

	for (const [span, min, max] of [
		["hours", ts(2025, 2, 30, 20), ts(2025, 2, 31, 4)],
		["days", ts(2025, 0, 30), ts(2025, 2, 2)],
		["weeks", ts(2024, 0, 1), ts(2025, 6, 1)],
		["months", ts(2015, 0, 1), ts(2025, 0, 1)],
		["decades", ts(1900, 0, 1), ts(2025, 0, 1)],
	])
		it(`never run into each other over ${span}`, () => {
			for (let shift = 0; shift < 1; shift += 0.125) {
				const d = (max - min) * shift;
				const s = scene({
					x: [
						dates(min + d, max + d),
						dates(min, max, { ...DATE_ROW, top: DATE_ROW.height }),
					],
				});
				assert.ok(labels(s, PERIOD).length >= 2);
				assert.deepEqual(collisions(s), []);
			}
		});
});

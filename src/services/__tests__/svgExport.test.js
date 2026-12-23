import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { near } from "../../__tests__/assertions.js";
import { column, dataset, series } from "../../store/__tests__/workspace.js";
import { THEMES } from "../../themes.js";
import { exportToSVG } from "../svgExport.js";

const estimate = (text, size) => text.length * size * 0.6;

const axis = (id, extra) => ({
	id,
	name: id,
	min: 0,
	max: 10,
	showGrid: true,
	xMode: "numeric",
	position: "left",
	color: "#000",
	...extra,
});

/** Two x axes below each other, two y axes on the left and one on the right. */
const plot = {
	datasets: [
		dataset("ds-1", {
			columns: ["T<x>", "A", "B"],
			xAxisColumn: "T<x>",
			xAxisId: "axis-1",
			rowCount: 3,
			data: [column([0, 5, 10]), column([1, 2, 3]), column([4, 5, 6])],
		}),
		dataset("ds-2", {
			columns: ["U", "C"],
			xAxisColumn: "U",
			xAxisId: "axis-2",
			rowCount: 3,
			data: [column([0, 1, 2]), column([7, 8, 9])],
		}),
	],
	series: [
		series("a", { name: 'Alpha <b>&"', yColumn: "A", lineStyle: "dashed" }),
		series("b", {
			name: "Beta",
			yColumn: "B",
			yAxisId: "axis-3",
			lineStyle: "dotted",
			pointStyle: "none",
		}),
		series("h", { name: "Hidden", yColumn: "A", hidden: true }),
		series("c", {
			name: "Gamma",
			sourceId: "ds-2",
			yColumn: "C",
			yAxisId: "axis-2",
			lineStyle: "none",
			pointStyle: "square",
		}),
	],
	xAxes: [axis("axis-1", { name: "" }), axis("axis-2", { name: "" })],
	yAxes: [
		axis("axis-1"),
		axis("axis-2", { position: "right" }),
		axis("axis-3", { showGrid: false }),
	],
	theme: THEMES.light,
	width: 900,
	height: 600,
};

function render({ options, measure = estimate, fonts, ...changes } = {}) {
	const { theme, width, height, ...content } = { ...plot, ...changes };
	const image = { width, height, ...options };
	return exportToSVG(content, image, theme, measure, fonts);
}

/** Every `<name …>` with its attributes, in the order of the file. */
const tags = (svg, name) =>
	Array.from(
		svg.matchAll(new RegExp(`<${name}\\s([^>]*?)/?>([^<]*)`, "g")),
		(m) => {
			const attributes = {};
			for (const [, key, value] of m[1].matchAll(/([\w-]+)="([^"]*)"/g))
				attributes[key] = value;
			return { ...attributes, text: m[2] };
		},
	);
const box = (tag) =>
	Object.fromEntries(
		["x", "y", "width", "height"].map((key) => [key, Number(tag[key])]),
	);
/** Where the plot area is, whose insides are an SVG of their own. */
function frame(svg) {
	const area = box(tags(svg, "svg")[1]);
	const [, down] = svg.match(/<g transform="translate\(0 ([\d.]+)\)">/);
	return { ...area, y: area.y + Number(down) };
}
/** The texts outside the legend, with their places. */
const labels = (svg) =>
	Array.from(
		svg.matchAll(
			/<text transform="translate\(([-\d.]+) ([-\d.]+)\)( rotate)?[^>]*text-anchor="(\w+)"[^>]*>(.*?)<\/text>/g,
		),
		([, x, y, turned, anchor, inner]) => ({
			x: Number(x),
			y: Number(y),
			turned: Boolean(turned),
			anchor,
			text: Array.from(inner.matchAll(/>([^<]*)</g), (m) => m[1]).join(""),
		}),
	);
/** The lines of the series. */
const seriesLines = (svg) =>
	tags(svg, "path").filter((path) => path["stroke-linejoin"]);
const legend = (svg) => svg.slice(svg.indexOf("<g><rect"));
const legendBox = (svg) => box(tags(legend(svg), "rect")[0]);
/** One series on the first axes. */
const one = (extra, changes) =>
	render({
		series: [series("s", { yColumn: "A", pointStyle: "none", ...extra })],
		...changes,
	});

describe("the exported SVG", () => {
	it("draws every series that has its data and its axis", () => {
		const paths = seriesLines(render());
		assert.equal(paths.length, 2, "Gamma has points only, one is hidden");
		assert.equal(seriesLines(one()).length, 1);
		for (const missing of [
			{ sourceId: "none" },
			{ yAxisId: "none" },
			{ yColumn: "none" },
		])
			assert.equal(seriesLines(one(missing)).length, 0);
	});

	it("puts the points where the axes say", () => {
		const svg = one({ pointStyle: "circle", lineStyle: "none" });
		const { x, y, width, height } = frame(svg);
		const points = tags(svg, "circle");
		assert.equal(points.length, 3);
		// (5, 2) on two axes from 0 to 10.
		near(Number(points[1].cx), x + width * 0.5, 0);
		near(Number(points[1].cy), y + height * 0.8, 0);
	});

	it("draws a line at its width and lets the dashes grow with it", () => {
		const line = (extra) => {
			const [path] = seriesLines(one(extra));
			return [path["stroke-width"], path["stroke-dasharray"]];
		};
		assert.deepEqual(line({}), ["1", undefined]);
		assert.deepEqual(line({ lineWidth: 2.5 }), ["2.5", undefined]);
		assert.deepEqual(line({ lineStyle: "dashed" }), ["1", "8,6"]);
		assert.deepEqual(line({ lineStyle: "dashed", lineWidth: 3 }), ["3", "24,18"]);
		// Thinner than normal keeps the normal pattern.
		assert.deepEqual(line({ lineStyle: "dotted", lineWidth: 0.5 }), [
			"0.5",
			"2,4",
		]);
	});

	it("escapes whatever the user or the theme wrote", () => {
		const evil = '"><script>alert(1)</script>';
		const svg = render({
			theme: { ...THEMES.light, fontFamily: evil, plotBg: evil },
			yAxes: [axis("axis-1", { title: evil }), ...plot.yAxes.slice(1)],
			options: { title: evil, legend: "top-right" },
		});
		for (const tag of ["<script", "<b>", "<x>"]) assert.ok(!svg.includes(tag));
		assert.ok(svg.includes("&lt;script&gt;"));
	});

	it("names the axes as the screen does", () => {
		const titles = (changes) => labels(render(changes)).map((l) => l.text);
		const texts = titles();
		for (const title of [
			"Alpha &lt;b&gt;&amp;&quot; / Hidden",
			"Beta",
			"T&lt;x&gt;",
			"U",
		])
			assert.ok(texts.includes(title), title);
		const named = titles({
			xAxes: [axis("axis-1", { name: "Time" }), plot.xAxes[1]],
			yAxes: plot.yAxes.with(2, axis("axis-3", { title: "Flow" })),
		});
		assert.ok(named.includes("Time") && named.includes("Flow"));
		assert.ok(!named.includes("Beta") && !named.includes("T&lt;x&gt;"));
	});

	it("puts round numbers at the ticks", () => {
		const numbers = labels(render()).filter((l) => /^[\d.]+$/.test(l.text));
		assert.ok(numbers.length > 9);
		for (const { text } of numbers) assert.ok(Number(text) % 0.5 === 0, text);
	});

	it("keeps the titles of the y axes clear of their numbers", () => {
		const all = labels(render());
		const titles = all.filter((l) => l.turned);
		assert.equal(titles.length, 3);
		for (const { text, x, turned, anchor } of all) {
			if (turned || anchor === "middle") continue;
			const long = estimate(text, 12);
			const left = anchor === "end" ? x - long : x;
			for (const title of titles)
				assert.ok(left + long <= title.x - 7 || left >= title.x + 7, text);
		}
	});

	it("thins out what is far finer than the image", () => {
		const n = 200_000;
		const data = (value) => ({
			data: Float32Array.from({ length: n }, (_, i) => value(i)),
			refPoint: 0,
		});
		const x = data((i) => (i / n) * 10);
		const [line] = seriesLines(
			one(
				{},
				{
					datasets: [
						dataset("ds-1", {
							...plot.datasets[0],
							rowCount: n,
							data: [x, data((i) => i % 11), x],
						}),
					],
				},
			),
		);
		const samples = line.d.match(/[ML]/g).length;
		assert.ok(samples > 1000 && samples < 5000);
	});

	it("survives a size with no room for a plot", () => {
		const svg = render({ width: 0, height: 0 });
		assert.doesNotMatch(svg, /NaN|Infinity|(width|height)="-/);
	});

	it("can be see-through, in millimetres and bring its fonts", () => {
		assert.ok(render().includes(`fill="${THEMES.light.plotBg}"`));
		const css = '@font-face{font-family:"IBM Plex Sans";src:url(data:,)}';
		const svg = render({
			options: {
				transparent: true,
				physical: { widthMm: 85, heightMm: 64.004 },
			},
			fonts: css,
		});
		assert.doesNotMatch(svg, /height="100%"|background:/);
		assert.match(
			svg,
			/^<svg width="85mm" height="64mm"[^>]*viewBox="0 0 900 600"/,
		);
		assert.ok(svg.includes(css));
	});
});

describe("on logarithmic axes", () => {
	const svg = one(
		{ pointStyle: "circle" },
		{
			datasets: [
				dataset("ds-1", {
					columns: ["X", "A"],
					xAxisColumn: "X",
					xAxisId: "axis-1",
					rowCount: 4,
					data: [column([1, 10, 100, 1000]), column([0.01, -5, 1, 100])],
				}),
			],
			xAxes: [axis("axis-1", { min: 1, max: 1000, scale: "log" })],
			yAxes: [axis("axis-1", { min: 0.001, max: 1e5, scale: "log" })],
		},
	);

	it("names the powers of ten and draws lighter lines between them", () => {
		const texts = labels(svg).map((t) => t.text);
		for (const label of ["0.001", "1000", "10⁴", "10⁵"])
			assert.ok(texts.includes(label), label);
		assert.match(svg, /stroke-opacity="0\.4"/);
	});

	it("leaves out a value that has no logarithm and breaks the line", () => {
		const x = tags(svg, "circle").map((c) => Number(c.cx));
		assert.equal(x.length, 3);
		near((x[1] - x[0]) / (x[2] - x[0]), 2 / 3);
		assert.equal(seriesLines(svg)[0].d.match(/M/g).length, 2);
	});
});

describe("legend and title", () => {
	it("lists the drawn series with their dashes and markers", () => {
		const list = legend(render({ options: { legend: "top-right" } }));
		assert.deepEqual(
			tags(list, "text").map((t) => t.text),
			["Alpha &lt;b&gt;&amp;&quot;", "Beta", "Gamma"],
		);
		assert.deepEqual(
			tags(list, "line").map((l) => l["stroke-dasharray"]),
			["6,4", "2,3"],
		);
		assert.equal(tags(list, "circle").length, 1);
	});

	it("puts the legend into a corner of the plot", () => {
		const svg = render({ options: { legend: "bottom-left" } });
		const outer = frame(svg);
		const inner = legendBox(svg);
		assert.ok(inner.x >= outer.x);
		assert.ok(inner.y + inner.height <= outer.y + outer.height);
	});

	it("makes room for a legend beside the plot", () => {
		const svg = render({ options: { legend: "outside-right" } });
		const area = frame(svg);
		assert.ok(area.width < frame(render()).width);
		const inner = legendBox(svg);
		const numbers = labels(svg).filter((l) => l.anchor === "start");
		assert.ok(numbers.length > 0);
		for (const { x, text } of numbers) {
			assert.ok(x > area.x + area.width);
			assert.ok(x + estimate(text, 12) < inner.x);
		}
		assert.ok(inner.x + inner.width <= plot.width);
	});

	it("puts the legend in rows above a plot that is too narrow", () => {
		const svg = render({
			width: 360,
			height: 400,
			options: { legend: "outside-right", title: "Narrow" },
		});
		const inner = legendBox(svg);
		assert.ok(inner.y + inner.height < frame(svg).y);
		const rows = tags(legend(svg), "text").map((t) => t.y);
		assert.ok(rows[0] === rows[1] && rows[1] !== rows[2]);
	});

	it("moves the plot down for a title, not for a blank one", () => {
		const plain = frame(render());
		const svg = render({ options: { title: "Pump 3" } });
		const title = tags(svg, "text").find((t) => t.text === "Pump 3");
		const area = frame(svg);
		assert.ok(+title.y < area.y && area.y > plain.y);
		near(area.y + area.height, plain.y + plain.height);
		assert.deepEqual(frame(render({ options: { title: "  " } })), plain);
	});

	it("measures with the given function", () => {
		const width = (size) =>
			legendBox(render({ options: { legend: "top-left" }, measure: () => size }))
				.width;
		assert.equal(width(100) - width(10), 90);
	});
});

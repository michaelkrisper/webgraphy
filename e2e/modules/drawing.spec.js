/* global draw, level, pixel, down, across, inked -- set on the page */
import { expect, test as base } from "./blank.js";

/**
 * What the renderer puts on the canvas, read back pixel by pixel. The plot
 * area is 100 × 80 px inside a margin of 10 px, and both axes run one unit
 * per pixel unless a test says otherwise, so the value (x, y) is drawn at
 * pixel (10 + x, 90 - y).
 */
const test = base.extend({
	page: async ({ page }, use) => {
		await page.evaluate(async () => {
			const { RendererCore } = await import("/src/chart/rendererCore.js");
			const canvas = new OffscreenCanvas(120, 100);
			const core = RendererCore.create(canvas, (reason) => {
				throw new Error(reason);
			});
			const column = (data) =>
				data instanceof Float32Array ? data : new Float32Array(data);

			/** Draws black on white; sets `ink(x, y)`, from 0 to 1. */
			window.draw = ({
				series = [],
				x = {},
				y = {},
				labels = [],
				overlay = [[], []],
				dpr = 1,
				interacting = false,
				highlight = null,
				keep = false,
			}) => {
				canvas.width = 120 * dpr;
				canvas.height = 100 * dpr;
				core.setViewport({
					width: 120,
					height: 100,
					padding: { top: 10, right: 10, bottom: 10, left: 10 },
					dpr,
				});
				core.setPlotBg([1, 1, 1]);
				core.setOverlay(
					new Float32Array(overlay[0]),
					overlay[0].length,
					overlay[1],
				);
				core.setLabels(
					labels.map((label) => ({
						color: "#000",
						font: "bold 20px sans-serif",
						align: "left",
						baseline: "alphabetic",
						...label,
					})),
				);
				if (!keep)
					core.setSeries(
						series.map(({ at, ...s }, i) => ({
							id: `s${i}`,
							xAxisId: "axis-1",
							yAxisId: "axis-1",
							hidden: false,
							xRef: 0,
							yRef: 0,
							lineStyle: "solid",
							pointStyle: "none",
							lineWidth: 1,
							lineColorRgba: [0, 0, 0, 1],
							pointColorRgba: [0, 0, 0, 1],
							...s,
							xData: column(at[0]),
							yData: column(at[1]),
						})),
					);
				core.setInteracting(interacting);
				core.setHighlight(highlight);
				core.drawFrame(
					[{ id: "axis-1", min: 0, max: 100, ...x }],
					[{ id: "axis-1", min: 0, max: 80, ...y }],
				);
				const { width, height } = canvas;
				const copy = new OffscreenCanvas(width, height).getContext("2d");
				copy.drawImage(canvas, 0, 0);
				const { data } = copy.getImageData(0, 0, width, height);
				window.ink = (x, y) => 1 - data[(y * width + x) * 4] / 255;
				window.pixel = (x, y) => [
					...data.subarray((y * width + x) * 4, (y * width + x) * 4 + 3),
				];
				/** Where a column or row is dark: [first, last] of every run. */
				const runs = (length, dark) => {
					const found = [];
					for (let i = 0; i < length; i++)
						if (dark(i) > 0.5) {
							if (found.at(-1)?.[1] === i - 1) found.at(-1)[1] = i;
							else found.push([i, i]);
						}
					return found;
				};
				window.down = (x) => runs(height, (y) => window.ink(x, y));
				window.across = (y) => runs(width, (x) => window.ink(x, y));
				/** The box around everything dark: [left, top, right, bottom]. */
				window.inked = () => {
					const box = [width, height, -1, -1];
					for (let y = 0; y < height; y++)
						for (let x = 0; x < width; x++)
							if (window.ink(x, y) > 0.5) {
								box[0] = Math.min(box[0], x);
								box[1] = Math.min(box[1], y);
								box[2] = Math.max(box[2], x);
								box[3] = Math.max(box[3], y);
							}
					return box;
				};
			};
			/** A level line at y = 40.5, that is in pixel row 49. */
			window.level = {
				at: [
					[0, 100],
					[40.5, 40.5],
				],
			};
		});
		await use(page);
	},
});

const between = (min, max) => ({
	asymmetricMatch: (n) => n >= min && n <= max,
	toString: () => `between ${min} and ${max}`,
});

test.describe("lines", () => {
	test("run from sample to sample and stay inside the plot", async ({
		page,
	}) => {
		const got = await page.evaluate(() => {
			draw({ series: [level] });
			const flat = [down(60), across(49)];
			draw({
				series: [
					{
						at: [
							[-500, 500],
							[-460, 540],
						],
					},
				],
			});
			return { flat, slope: [20, 30, 45].map((x) => down(x)[0][0]), box: inked() };
		});
		expect(got.flat).toEqual([[[49, 49]], [[10, 109]]]);
		// One pixel up per pixel to the right, until the top.
		const [a, b, c] = got.slope;
		expect([a - b, b - c]).toEqual([10, 15]);
		expect(got.box).toEqual([10, 10, between(48, 51), between(48, 51)]);
	});

	test("have the width asked for, more under the pointer", async ({ page }) => {
		const thick = await page.evaluate(() =>
			[
				[1, null, 1],
				[5, null, 1],
				[5, "s0", 1],
				[5, null, 2],
			].map(([lineWidth, highlight, dpr]) => {
				draw({ series: [{ ...level, lineWidth }], highlight, dpr });
				const [first, last] = down(60 * dpr)[0];
				return last - first + 1;
			}),
		);
		expect(thick).toEqual([1, 5, between(6, 8), 10]);
	});

	test("are dashed and dotted evenly, across samples", async ({ page }) => {
		const [dashed, dotted, wide] = await page.evaluate(() => {
			// A sample every 3 px must not restart the pattern.
			const x = Array.from({ length: 34 }, (_, i) => i * 3);
			const at = [x, x.map(() => 40.5)];
			return [
				["dashed", 1],
				["dotted", 1],
				["dashed", 2],
			].map(([lineStyle, lineWidth]) => {
				draw({ series: [{ at, lineStyle, lineWidth }] });
				return across(49).map(([start]) => start);
			});
		});
		const steps = (starts) => starts.slice(1).map((s, i) => s - starts[i]);
		for (const [starts, step] of [
			[dashed, 14],
			[dotted, 6],
			[wide, 28],
		]) {
			expect(starts.length).toBeGreaterThan(2);
			for (const s of steps(starts)) expect(s).toEqual(between(step - 1, step));
		}
	});

	test("break where a value is missing", async ({ page }) => {
		const got = await page.evaluate(() =>
			["solid", "dashed"].map((lineStyle) => {
				const at = [
					[0, 40, 50, 60, 100],
					[40.5, 40.5, NaN, 40.5, 40.5],
				];
				draw({ series: [{ at, lineStyle, lineWidth: 3 }] });
				return across(49).filter(([a, b]) => b > 52 && a < 68);
			}),
		);
		expect(got[0]).toEqual([]);
		expect(got[1]).toEqual([]);
	});

	test("follow a column stored relative to a reference", async ({ page }) => {
		const got = await page.evaluate(() => {
			const day = 1_767_222_000;
			draw({
				series: [
					{
						at: [
							[0, 50],
							[0.5, 0.5],
						],
						xRef: day,
						yRef: 1e6,
					},
				],
				x: { min: day, max: day + 100 },
				y: { min: 1e6 - 40, max: 1e6 + 40 },
			});
			return inked();
		});
		expect(got).toEqual([10, 49, between(59, 60), 49]);
	});

	test("are drawn in order, without hidden ones and lost axes", async ({
		page,
	}) => {
		const got = await page.evaluate(() => {
			const red = { ...level, lineColorRgba: [1, 0, 0, 1], lineWidth: 5 };
			const green = { ...level, lineColorRgba: [0, 1, 0, 1] };
			draw({
				series: [
					red,
					green,
					{ ...level, hidden: true },
					{ ...level, yAxisId: "axis-7" },
				],
			});
			return [pixel(60, 49), pixel(60, 47)];
		});
		expect(got).toEqual([
			[0, 255, 0],
			[255, 0, 0],
		]);
	});
});

test.describe("markers", () => {
	test("have their shape around the sample, and a halo", async ({ page }) => {
		const got = await page.evaluate(() =>
			["circle", "square", "cross"].map((pointStyle) => {
				draw({
					series: [
						{ ...level, lineWidth: 30 },
						{
							at: [[50], [40]],
							pointStyle,
							lineStyle: "none",
							pointColorRgba: [1, 0, 0, 1],
						},
					],
				});
				const rows = [];
				for (let y = 46; y < 54; y++) {
					let row = "";
					for (let x = 56; x < 64; x++) {
						const [r, g] = pixel(x, y);
						row += g > 128 ? "." : r > 128 ? "#" : " ";
					}
					rows.push(row);
				}
				return rows;
			}),
		);
		expect(got).toEqual([
			[
				"  ....  ",
				" .####. ",
				".######.",
				".######.",
				".######.",
				".######.",
				" .####. ",
				"  ....  ",
			],
			[
				"........",
				".######.",
				".######.",
				".######.",
				".######.",
				".######.",
				".######.",
				"........",
			],
			[
				"..    ..",
				".##  ##.",
				" ###### ",
				"  ####  ",
				"  ####  ",
				" ###### ",
				".##  ##.",
				"..    ..",
			],
		]);
	});

	test("stand on samples without neighbours", async ({ page }) => {
		const got = await page.evaluate(() => {
			draw({
				series: [
					{
						at: [
							[20, 50, 80],
							[40, NaN, 40],
						],
						pointStyle: "square",
						lineStyle: "none",
					},
				],
			});
			return across(50);
		});
		expect(got).toEqual([
			[27, 32],
			[87, 92],
		]);
	});
});

test.describe("logarithmic axes", () => {
	test("give every power of ten the same room", async ({ page }) => {
		const got = await page.evaluate(() => {
			draw({
				series: [
					{
						at: [
							[1, 10, 100],
							[1, 10, 100],
						],
						xRef: 0,
						pointStyle: "square",
						lineStyle: "none",
					},
				],
				x: { min: 0.1, max: 1000, scale: "log" },
				y: { min: 0.1, max: 1000, scale: "log" },
			});
			return [30, 50, 70].map((y) => across(y));
		});
		expect(got).toEqual([[[82, 87]], [[57, 62]], [[32, 37]]]);
	});

	test("break the line at a value without a logarithm", async ({ page }) => {
		const got = await page.evaluate(() =>
			["solid", "dashed"].map((lineStyle) => {
				draw({
					series: [
						{
							at: [
								[0, 40, 50, 60, 100],
								[10, 10, -1, 10, 10],
							],
							lineStyle,
							lineWidth: 5,
						},
					],
					y: { min: 1, max: 100, scale: "log" },
				});
				return across(50).filter(([a, b]) => b > 53 && a < 67);
			}),
		);
		expect(got).toEqual([[], []]);
	});
});

test.describe("many samples", () => {
	/** A sine between y = 20 and 60 with one spike to 78, 1000 per pixel. */
	const spiky = `((n, x) => {
		const y = Float32Array.from({ length: n }, (_, i) => 40 + 20 * Math.sin(i));
		y[n / 2] = 78;
		return [Float32Array.from({ length: n }, (_, i) => x(i / n)), y];
	})`;

	test("keep every extreme, at rest and in motion", async ({ page }) => {
		const got = await page.evaluate((spiky) => {
			const at = eval(spiky)(100_000, (t) => t * 100);
			return [false, true].flatMap((interacting) =>
				["none", "square"].map((pointStyle) => {
					draw({ series: [{ at, pointStyle }], interacting });
					const band = down(30);
					return [band[0][0], band.at(-1)[1], down(60)[0][0]];
				}),
			);
		}, spiky);
		for (const extremes of got)
			expect(extremes).toEqual([between(26, 31), between(69, 74), between(8, 13)]);
	});

	test("keep a gap open", async ({ page }) => {
		const got = await page.evaluate((spiky) => {
			const at = eval(spiky)(100_000, (t) => t * 100);
			at[1].fill(NaN, 50_000, 60_000);
			draw({ series: [{ at }] });
			return [down(55), down(65), down(75)].map((runs) => runs.length);
		}, spiky);
		expect(got).toEqual([1, 0, 1]);
	});

	test("fill a logarithmic x axis from end to end", async ({ page }) => {
		const got = await page.evaluate((spiky) => {
			const at = eval(spiky)(100_000, (t) => 10 ** (t * 4));
			draw({ series: [{ at }], x: { min: 1, max: 1e4, scale: "log" } });
			return [15, 40, 80, 105].map((x) => down(x)[0]);
		}, spiky);
		for (const band of got)
			expect(band).toEqual([between(26, 31), between(69, 74)]);
	});

	test("a pan moves the picture, a zoom shows more", async ({ page }) => {
		const got = await page.evaluate((spiky) => {
			const at = eval(spiky)(100_000, (t) => t * 100);
			draw({ series: [{ at }] });
			const spikeAt = () => across(14).map(([a]) => a);
			const before = spikeAt();
			draw({ keep: true, x: { min: 20, max: 120 } });
			const panned = spikeAt();
			draw({ keep: true, x: { min: 45, max: 55 } });
			return [before, panned, spikeAt()].map((x) => x[0]);
		}, spiky);
		expect(got).toEqual([between(59, 60), between(39, 40), between(59, 60)]);
	});
});

test("a series given new data draws the new data", async ({ page }) => {
	const got = await page.evaluate(() =>
		["solid", "dashed"].map((lineStyle) => {
			const line = (y) => ({
				at: [
					[0, 100],
					[y, y],
				],
				lineStyle,
				lineWidth: 3,
			});
			const first = line(40.5);
			const again = { ...first, at: first.at.map((c) => new Float32Array(c)) };
			return [again, line(20.5), again].map((series) => {
				draw({ series: [series] });
				return down(12);
			});
		}),
	);
	for (const rows of got)
		expect(rows).toEqual([[[48, 50]], [[68, 70]], [[48, 50]]]);
});

test("grid and surfaces may cover the margin, too", async ({ page }) => {
	const got = await page.evaluate(() => {
		const group = { rgba: [0, 0, 0, 1], width: 1 };
		draw({
			overlay: [
				[0, 5.5, 120, 5.5, 0, 90, 10, 90, 0, 100],
				[
					{ ...group, topology: "LINES", offset: 0, count: 2 },
					{ ...group, topology: "TRIANGLES", offset: 2, count: 3 },
				],
			],
		});
		return [across(5), down(1), down(50)];
	});
	expect(got).toEqual([
		[[0, 119]],
		[
			[5, 5],
			[90, between(97, 99)],
		],
		[[5, 5]],
	]);
});

test.describe("labels", () => {
	const drawn = (page, labels, options) =>
		page.evaluate(
			([labels, options]) => {
				draw({ labels, ...options });
				return inked();
			},
			[labels, options],
		);

	test("sit where their alignment says", async ({ page }) => {
		const at = { text: "HH", x: 60, y: 50 };
		const left = await drawn(page, [at]);
		const right = await drawn(page, [{ ...at, align: "right" }]);
		const center = await drawn(page, [{ ...at, align: "center" }]);
		expect(left).toEqual([between(60, 63), between(34, 37), between(80, 92), 49]);
		expect(right[2]).toEqual(between(56, 60));
		expect((center[0] + center[2]) / 2).toEqual(between(58, 61));
		const middle = await drawn(page, [{ ...at, baseline: "middle" }]);
		expect((middle[1] + middle[3]) / 2).toEqual(between(47, 52));
	});

	test("turn by a quarter for the y axes", async ({ page }) => {
		const flat = await drawn(page, [{ text: "HHH", x: 60, y: 50 }]);
		const up = await drawn(page, [{ text: "HHH", x: 60, y: 80, rot: -1 }]);
		const down = await drawn(page, [{ text: "HHH", x: 60, y: 20, rot: 1 }]);
		const size = ([l, t, r, b]) => [r - l, b - t];
		expect(size(up)).toEqual(size(flat).reverse());
		expect(size(down)).toEqual(size(flat).reverse());
		expect(up[3]).toBeLessThan(80);
		expect(down[1]).toBeGreaterThanOrEqual(20);
	});

	test("are as sharp as the screen", async ({ page }) => {
		const one = await drawn(page, [{ text: "HH", x: 20, y: 50 }]);
		const two = await drawn(page, [{ text: "HH", x: 20, y: 50 }], { dpr: 2 });
		for (const side of [0, 1, 2, 3])
			expect(two[side] / 2 - one[side]).toEqual(between(-1.5, 1.5));
	});

	test("mix colours and carry a background with a mark", async ({ page }) => {
		const colors = await page.evaluate(() => {
			draw({
				labels: [
					{
						text: "",
						x: 20,
						y: 30,
						segments: [
							{ text: "H", color: "#f00" },
							{ text: "H", color: "#00f" },
						],
					},
					{
						text: " ",
						x: 60,
						y: 70,
						bg: "#0f0",
						tick: { x: 50, color: "#f0f" },
					},
				],
			});
			const seen = new Set();
			for (let y = 0; y < 100; y++)
				for (let x = 0; x < 120; x++) seen.add(pixel(x, y).join());
			return [
				["255,0,0", "0,0,255"].every((color) => seen.has(color)),
				pixel(61, 65),
				pixel(50, 65),
			];
		});
		expect(colors).toEqual([true, [0, 255, 0], [255, 0, 255]]);
	});

	test("of one row do not run into each other", async ({ page }) => {
		const row = (cullGroup) => [
			{ text: "HH", x: 20, y: 50, cullGroup },
			{ text: "HH", x: 35, y: 50, cullGroup },
		];
		const alone = await drawn(page, row("days").slice(0, 1));
		expect(await drawn(page, row("days"))).toEqual(alone);
		expect(await drawn(page, row())).not.toEqual(alone);
	});

	test("are right when more were drawn than fit into the texture", async ({
		page,
	}) => {
		const same = await page.evaluate(() => {
			const label = { text: "HH", x: 20, y: 50 };
			draw({ labels: [label] });
			const before = JSON.stringify([inked(), down(23), across(40)]);
			for (let frame = 0; frame < 40; frame++)
				draw({
					labels: Array.from({ length: 40 }, (_, i) => ({
						text: `${frame} times ${i}`,
						font: "bold 40px sans-serif",
						x: 0,
						y: 50,
					})),
				});
			draw({ labels: [{ text: "W".repeat(2000), x: 0, y: 90 }, label] });
			return before === JSON.stringify([inked(), down(23), across(40)]);
		});
		expect(same).toBe(true);
	});
});

test("says why it cannot draw", async ({ page }) => {
	const reasons = await page.evaluate(async () => {
		const { RendererCore } = await import("/src/chart/rendererCore.js");
		const reasons = [];
		const taken = new OffscreenCanvas(1, 1);
		taken.getContext("2d");
		RendererCore.create(taken, (reason) => reasons.push(reason));
		WebGL2RenderingContext.prototype.getShaderParameter = () => false;
		RendererCore.create(new OffscreenCanvas(1, 1), (reason) =>
			reasons.push(reason),
		);
		return reasons;
	});
	expect(reasons).toEqual(["no-webgl2", "shader"]);
});

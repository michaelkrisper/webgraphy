import { readFile } from "node:fs/promises";
import { expect, test, toasts } from "./blank.js";

/** 5000 rows of x and y, one series on the first axes. */
const plotData = (page) =>
	page.evaluate(() => {
		const column = (values) => ({
			isFloat64: false,
			refPoint: 0,
			bounds: { min: Math.min(...values), max: Math.max(...values) },
			data: Float32Array.from(values),
		});
		const rows = Array.from({ length: 5000 }, (_, i) => i);
		const dataset = (id) => ({
			id,
			name: `${id}.csv`,
			columns: ["x", "y"],
			rowCount: rows.length,
			xAxisColumn: "x",
			xAxisId: "axis-1",
			data: [column(rows), column(rows.map((i) => i % 10))],
		});
		const series = (sourceId) => ({
			id: `of-${sourceId}`,
			sourceId,
			name: "Größe",
			yColumn: "y",
			yAxisId: "axis-1",
			pointStyle: "none",
			pointColor: "#ff0000",
			lineStyle: "solid",
			lineColor: "#ff0000",
			lineWidth: 40,
		});
		const axis = (min, max) => ({ id: "axis-1", name: "", min, max });
		window.plot = {
			datasets: [dataset("a"), dataset("b")],
			series: [series("a"), series("b")],
			xAxes: [{ ...axis(10, 19), showGrid: true, xMode: "numeric" }],
			yAxes: [{ ...axis(0, 9), showGrid: true, position: "left", color: "#000" }],
		};
	});

/**
 * The browser's save dialog, answered by itself: a real file in the private
 * storage of the page, or an error by name.
 */
const answerPicker = (page, answer) =>
	page.evaluate((answer) => {
		window.asked = [];
		window.showSaveFilePicker = async (options) => {
			window.asked.push(options);
			if (answer.error) throw new DOMException("no", answer.error);
			const folder = await navigator.storage.getDirectory();
			return folder.getFileHandle(answer.name, { create: true });
		};
	}, answer);
const savedText = (page, name) =>
	page.evaluate(async (name) => {
		const folder = await navigator.storage.getDirectory();
		return (await (await folder.getFileHandle(name)).getFile()).text();
	}, name);
const withoutPicker = (page) =>
	page.evaluate(() => {
		delete window.showSaveFilePicker;
	});

/** Runs `act` and reads the files the browser downloads. */
async function downloads(page, count, act) {
	const files = [];
	page.on("download", (download) => files.push(download));
	await act();
	await expect.poll(() => files.length).toBe(count);
	return Object.fromEntries(
		await Promise.all(
			files.map(async (file) => [
				file.suggestedFilename(),
				await readFile(await file.path()),
			]),
		),
	);
}

const exportDataset = (page) =>
	page.evaluate(async () => {
		const { exportDatasetCsv } = await import("/src/services/csvExport.js");
		await exportDatasetCsv(window.plot.datasets[0]);
	});
const exportVisible = (page, change = {}) =>
	page.evaluate(async (change) => {
		const { exportVisibleCsv } = await import("/src/services/csvExport.js");
		await exportVisibleCsv({ ...window.plot, ...change });
	}, change);

test.describe("CSV", () => {
	test.beforeEach(({ page }) => plotData(page));

	test("goes where the user says, complete and as UTF-8 with BOM", async ({
		page,
	}) => {
		await answerPicker(page, { name: "mine.csv" });
		await exportDataset(page);
		expect(await page.evaluate(() => window.asked)).toMatchObject([
			{ suggestedName: "a.csv", types: [{ accept: { "text/csv": [".csv"] } }] },
		]);
		const lines = (await savedText(page, "mine.csv")).trimEnd().split("\r\n");
		expect(lines).toHaveLength(5001);
		expect([lines[0], lines[12]]).toEqual(["x,y", "11,1"]);
		expect(await toasts(page)).toEqual([
			["success", "Exported 5,000 rows to mine.csv", ""],
		]);
	});

	test("cancelling saves nothing and says nothing", async ({ page }) => {
		await answerPicker(page, { error: "AbortError" });
		await exportDataset(page);
		expect(await toasts(page)).toEqual([]);
	});

	test("downloads when the browser refuses to ask", async ({ page }) => {
		await answerPicker(page, { error: "SecurityError" });
		const files = await downloads(page, 1, () => exportDataset(page));
		expect([...files["a.csv"].subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
	});

	test("a file that cannot be written is reported", async ({ page }) => {
		await answerPicker(page, { name: "full.csv" });
		await page.evaluate(() => {
			FileSystemWritableFileStream.prototype.write = async () => {
				throw new Error("disk full");
			};
		});
		await exportDataset(page);
		expect(await toasts(page)).toEqual([
			["error", "CSV export failed: disk full", ""],
		]);
	});

	test("the visible part comes as one file per dataset", async ({ page }) => {
		// Several files: asking for each needs a click for each.
		await answerPicker(page, { name: "one.csv" });
		const files = await downloads(page, 2, () => exportVisible(page));
		expect(Object.keys(files).sort()).toEqual(["a-visible.csv", "b-visible.csv"]);
		const lines = files["a-visible.csv"].toString().trimEnd().split("\r\n");
		expect(lines.slice(1)).toHaveLength(10);
		expect([lines[1], lines[10]]).toEqual(["10,0", "19,9"]);
		expect(await page.evaluate(() => window.asked)).toEqual([]);
	});

	test("no file where nothing is visible", async ({ page }) => {
		await exportVisible(page, { xAxes: [{ id: "axis-1", min: -9, max: -5 }] });
		expect(await toasts(page)).toEqual([
			["info", "No plotted data in the visible range", ""],
		]);
	});
});

test.describe("opening files", () => {
	const choose = (page) =>
		page.evaluate(async () => {
			const { chooseImportFiles } = await import("/src/utils/fileAccess.js");
			const files = await chooseImportFiles();
			return files && Promise.all(files.map((f) => f.text()));
		});
	const answer = (page, error) =>
		page.evaluate((error) => {
			window.showOpenFilePicker = async () => {
				if (error) throw new DOMException("no", error);
				return [{ getFile: async () => new File(["1"], "a.csv") }];
			};
		}, error);

	test("asks with the browser's dialog", async ({ page }) => {
		await answer(page);
		expect(await choose(page)).toEqual(["1"]);
		await answer(page, "AbortError");
		expect(await choose(page)).toBe(null);
	});

	test("asks with a file input where that is refused", async ({ page }) => {
		await answer(page, "SecurityError");
		page.once("filechooser", (chooser) =>
			chooser.setFiles(
				["1", "2"].map((n) => ({
					name: `${n}.csv`,
					mimeType: "text/csv",
					buffer: Buffer.from(n),
				})),
			),
		);
		expect(await choose(page)).toEqual(["1", "2"]);
		expect(await page.locator("input").count()).toBe(0);
	});
});

test.describe("images", () => {
	test.beforeEach(({ page }) => plotData(page));

	/** Renders the plot and reads the result back. */
	const render = (page, request) =>
		page.evaluate(async (request) => {
			const { renderImage } = await import("/src/services/export.js");
			const { THEMES } = await import("/src/themes.js");
			const blob = await renderImage(
				window.plot,
				{ format: "png", width: 400, height: 300, pixelRatio: 2, ...request },
				THEMES.light,
			);
			if (request.format === "svg") return blob.text();
			const bitmap = await createImageBitmap(blob);
			const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
			const ctx = canvas.getContext("2d");
			ctx.drawImage(bitmap, 0, 0);
			const bytes = new Uint8Array(await blob.arrayBuffer());
			const phys = new TextDecoder("latin1").decode(bytes).indexOf("pHYs");
			const { width, height } = canvas;
			return {
				size: [width, height],
				corner: [...ctx.getImageData(1, 1, 1, 1).data],
				middle: [...ctx.getImageData(width / 2, height / 2, 1, 1).data],
				dotsPerMetre: new DataView(bytes.buffer).getUint32(phys + 4),
			};
		}, request);

	test("a PNG has the size, the resolution and the line", async ({ page }) => {
		expect(await render(page, {})).toEqual({
			size: [800, 600],
			corner: [255, 255, 255, 255],
			middle: [255, 0, 0, 255],
			dotsPerMetre: Math.round((192 / 25.4) * 1000),
		});
	});

	test("a see-through PNG has no background", async ({ page }) => {
		const { corner, middle } = await render(page, { transparent: true });
		expect([corner[3], middle]).toEqual([0, [255, 0, 0, 255]]);
	});

	test("an SVG brings its fonts, unless they are gone", async ({ page }) => {
		const request = { format: "svg", title: "Pump", legend: "top-right" };
		const svg = await render(page, request);
		expect(svg.match(/@font-face\{font-family:"IBM Plex Sans"/g)).toHaveLength(2);
		expect(svg).toContain("base64,d09GMg"); // "wOF2"
		expect(svg).toContain(">Größe</text>");
		expect(svg).toContain(">Pump</text>");

		await page.route("**/*.woff2", (route) => route.fulfill({ status: 404 }));
		expect(await render(page, request)).not.toContain("@font-face");
	});

	test("one that no canvas can hold is refused before asking", async ({
		page,
	}) => {
		await answerPicker(page, { name: "huge.png" });
		const error = await page.evaluate(async () => {
			const { exportImage } = await import("/src/services/export.js");
			const { THEMES } = await import("/src/themes.js");
			const size = { width: 20000, height: 20000, pixelRatio: 1 };
			return exportImage(
				window.plot,
				{ format: "png", ...size },
				THEMES.light,
			).catch((e) => [e.name, e.message, window.asked.length]);
		});
		expect(error).toEqual([
			"CanvasSizeError",
			expect.stringContaining("20000"),
			0,
		]);
	});

	test("saving goes through the browser's dialog", async ({ page }) => {
		const save = (format) =>
			page.evaluate(async (format) => {
				const { exportImage } = await import("/src/services/export.js");
				const { THEMES } = await import("/src/themes.js");
				await exportImage(
					window.plot,
					{ format, width: 200, height: 100, pixelRatio: 1, fileName: "plot" },
					THEMES.light,
				);
				return window.asked?.at(-1)?.suggestedName;
			}, format);
		await answerPicker(page, { name: "x.svg" });
		expect(await save("svg")).toBe("plot.svg");
		expect(await savedText(page, "x.svg")).toMatch(/^<svg width="200"/);
		await withoutPicker(page);
		const files = await downloads(page, 1, () => save("png"));
		expect(files["plot.png"].subarray(1, 4).toString()).toBe("PNG");
	});
});

test.describe("copying the chart", () => {
	/** Copies a red pixel; `failure` names what goes wrong. */
	const copy = (page, failure) =>
		page.evaluate(async (failure) => {
			const { copyImageToClipboard } = await import("/src/utils/copyImage.js");
			if (failure === "denied")
				navigator.clipboard.write = async () => {
					throw new DOMException("no", "NotAllowedError");
				};
			if (failure === "unsupported") delete window.ClipboardItem;
			return copyImageToClipboard(async () => {
				if (failure === "render") throw new Error("no memory");
				if (failure === "size")
					throw Object.assign(new Error("Too large"), {
						name: "CanvasSizeError",
					});
				const canvas = new OffscreenCanvas(3, 2);
				canvas.getContext("2d").fillRect(0, 0, 3, 2);
				return canvas.convertToBlob();
			});
		}, failure);

	test("puts a PNG on the clipboard", async ({ page, context }) => {
		await context.grantPermissions(["clipboard-read", "clipboard-write"]);
		expect(await copy(page)).toBe(true);
		const copied = await page.evaluate(async () => {
			const [item] = await navigator.clipboard.read();
			const { width, height } = await createImageBitmap(
				await item.getType("image/png"),
			);
			return [width, height];
		});
		expect(copied).toEqual([3, 2]);
		expect(await toasts(page)).toEqual([
			["success", "Chart copied to the clipboard", ""],
		]);
	});

	for (const [failure, message] of [
		["denied", /denied access to the clipboard/],
		["unsupported", /cannot copy images/],
		["render", /^Could not copy the chart: no memory$/],
		["size", /^Too large$/],
	])
		test(`tells why it failed: ${failure}`, async ({ page, context }) => {
			await context.grantPermissions(["clipboard-read", "clipboard-write"]);
			expect(await copy(page, failure)).toBe(false);
			expect(await toasts(page)).toEqual([
				["error", expect.stringMatching(message), ""],
			]);
		});
});

test.describe("session files", () => {
	/** Opens a session with one dataset named `name`, or a broken file. */
	const open = (page, name) =>
		page.evaluate(async (name) => {
			const { openSession } = await import("/src/services/session.js");
			const { encodeSession } = await import("/src/services/sessionFormat.js");
			const { graphStore } = await import("/src/store/graphStore.js");
			const content = {
				...graphStore.getState(),
				series: [],
				datasets: [{ ...window.plot.datasets[0], id: name, name }],
			};
			const bytes = name === "broken" ? ["1"] : [await encodeSession(content)];
			return openSession(new File(bytes, `${name}.webgraphy`));
		}, name);
	const datasets = (page) =>
		page.evaluate(async () => {
			const { graphStore } = await import("/src/store/graphStore.js");
			return graphStore.getState().datasets.map((ds) => ds.name);
		});

	test.beforeEach(async ({ page }) => {
		await plotData(page);
		await page.evaluate(async () => {
			const { graphStore } = await import("/src/store/graphStore.js");
			graphStore.setState({ isLoaded: true });
		});
	});

	test("replaces a workspace only when told to, as one step", async ({
		page,
	}) => {
		expect(await open(page, "first")).toBe(true);
		expect(await datasets(page)).toEqual(["first"]);

		const refused = open(page, "second");
		await page.getByRole("button", { name: "Cancel" }).click();
		expect(await refused).toBe(false);
		expect(await datasets(page)).toEqual(["first"]);

		const accepted = open(page, "second");
		await page.getByRole("button", { name: "Replace workspace" }).click();
		expect(await accepted).toBe(true);
		expect(await datasets(page)).toEqual(["second"]);
		await page.evaluate(async () => {
			const { graphStore } = await import("/src/store/graphStore.js");
			graphStore.getState().undo();
		});
		expect(await datasets(page)).toEqual(["first"]);
	});

	test("a broken file changes nothing", async ({ page }) => {
		expect(await open(page, "broken")).toBe(false);
		expect(await datasets(page)).toEqual([]);
		expect(await toasts(page)).toEqual([
			["error", expect.stringMatching(/^Could not open session "broken/), ""],
		]);
	});

	test("saving asks where, and has nothing to do when empty", async ({
		page,
	}) => {
		const save = () =>
			page.evaluate(async () => {
				const { saveSession } = await import("/src/services/session.js");
				await saveSession();
			});
		await answerPicker(page, { name: "mine.webgraphy" });
		await save();
		await open(page, "data");
		await save();
		expect(await page.evaluate(() => window.asked)).toMatchObject([
			{ suggestedName: expect.stringMatching(/^webgraphy-[\d-]+\.webgraphy$/) },
		]);
		expect((await toasts(page)).map(([, message]) => message)).toEqual([
			"Nothing to save — import some data first.",
			'Opened session "data.webgraphy" (1 dataset, 0 series)',
			'Saved session "mine.webgraphy" (1 dataset, 0 series)',
		]);
	});
});

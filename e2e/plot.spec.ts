import { expect, test, type Page } from "@playwright/test";
import {
	chartLabel,
	emptyApp,
	importCsv,
	importFixture,
	plotCanvas,
} from "./helpers";

/** Working on the plot itself: pins, panels, ranges and what lies on top. */

const cursors = (page: Page) =>
	page.getByRole("region", { name: "Cursor measurement" });
const statistics = (page: Page) =>
	page.getByRole("region", { name: "Visible range statistics" });

/** A point of the plot area, given as a share of its size. */
async function at(page: Page, x: number, y: number) {
	const box = (await page.locator(".plot-area").boundingBox())!;
	return [box.x + box.width * x, box.y + box.height * y] as const;
}

const deleteData = (page: Page) =>
	page.getByRole("button", { name: "Delete Dataset" }).click();

test.beforeEach(async ({ page }) => {
	await emptyApp(page);
	await importFixture(page);
	// Until the axes show the data.
	await expect.poll(() => chartLabel(page)).not.toContain("from 0 to 100");
});

test("measurements and statistics go with the data", async ({ page }) => {
	await page.mouse.click(...(await at(page, 0.5, 0.5)));
	await expect(cursors(page)).toBeVisible();
	await page.keyboard.press("s");
	await expect(statistics(page)).toBeVisible();

	await deleteData(page);
	await expect(plotCanvas(page)).toHaveAttribute("aria-label", /Empty chart/);
	await expect(cursors(page)).toBeHidden();
	await expect(statistics(page)).toBeHidden();

	// The next click starts a new measurement.
	await importCsv(
		page,
		"next.csv",
		"x,y\n0,1\n1,2\n2,3\n3,4",
		/1 data series: y/,
	);
	await page.mouse.click(...(await at(page, 0.5, 0.5)));
	await expect(cursors(page)).toContainText("click to set B");
});

test("a double click beside the plot leaves the measurement alone", async ({
	page,
}) => {
	await page.mouse.click(...(await at(page, 0.5, 0.5)));
	await expect(cursors(page)).toBeVisible();
	await page.mouse.dblclick(...(await at(page, 0.5, 0.005)));
	await expect(cursors(page)).toBeVisible();
});

test("the range fields show where the axis is heading", async ({ page }) => {
	const zone = page.locator('.axis-zone[data-kind="x"]');
	await zone.focus();
	await page.keyboard.press("+");
	await page.keyboard.press("r");
	const min = page.getByRole("textbox", { name: "Min" });
	const typed = Number(await min.inputValue());
	await page.keyboard.press("Escape");
	// The chart describes itself once the axis has arrived.
	await expect
		.poll(async () => {
			const range = /from (-?[\d.]+)/.exec(await chartLabel(page));
			return Math.abs(Number(range?.[1]) - typed);
		})
		.toBeLessThan(0.5);
});

test("the wheel over the legend zooms the plot", async ({ page }) => {
	const before = await chartLabel(page);
	await page.locator(".legend-container").hover();
	await page.mouse.wheel(0, -300);
	await expect.poll(() => chartLabel(page)).not.toBe(before);
});

test("the tooltip stays while the keyboard moves the view", async ({
	page,
}) => {
	const tooltip = page.locator(".chart-tooltip");
	await page.mouse.move(...(await at(page, 0.5, 0.5)));
	await expect(tooltip).toBeVisible();
	await page.evaluate(() => {
		const node = document.querySelector(".chart-tooltip")!;
		new MutationObserver(() => {
			document.body.dataset.tooltipHidden = "yes";
		}).observe(node, { attributeFilter: ["hidden"] });
	});
	const before = await chartLabel(page);
	await page.keyboard.press("ArrowRight");
	await expect.poll(() => chartLabel(page)).not.toBe(before);
	expect(await page.evaluate(() => document.body.dataset.tooltipHidden)).toBe(
		undefined,
	);
});

test("keys belong to the field or the overlay that has the focus", async ({
	page,
}) => {
	const before = await chartLabel(page);
	/** What the plot would do with them: pan, zoom, statistics, help. */
	const press = async () => {
		for (const key of ["ArrowRight", "+", "s"]) await page.keyboard.press(key);
		// Long enough for an axis to start moving.
		await page.waitForTimeout(300);
		expect(await chartLabel(page)).toBe(before);
		await expect(statistics(page)).toBeHidden();
	};

	// A field on the page.
	await page.evaluate(() => {
		document
			.querySelector(".sidebar")!
			.append(document.createElement("textarea"));
	});
	await page.locator("textarea").focus();
	await press();
	await expect(page.locator("textarea")).toHaveValue("+s");

	// A popover, then a dialog, neither with a field in focus.
	await page.getByRole("button", { name: "More", exact: true }).click();
	await press();
	await page.keyboard.press("Escape");
	await page.locator("textarea").blur();
	await page.keyboard.press("?");
	await expect(page.getByRole("dialog")).toBeVisible();
	await press();
	await page.keyboard.press("Escape");

	await plotCanvas(page).focus();
	await page.keyboard.press("s");
	await expect(statistics(page)).toBeVisible();
});

test("Ctrl+C copies the tooltip, unless text is selected", async ({
	page,
	context,
}) => {
	await context.grantPermissions(["clipboard-read", "clipboard-write"]);
	const clipboard = () => page.evaluate(() => navigator.clipboard.readText());
	await page.evaluate(() => navigator.clipboard.writeText("before"));
	await page.mouse.move(...(await at(page, 0.5, 0.5)));
	await expect(page.locator(".chart-tooltip")).toBeVisible();

	await page.evaluate(() => {
		const text = document.createElement("p");
		text.append("selected");
		document.body.append(text);
		getSelection()!.selectAllChildren(text);
	});
	await page.keyboard.press("Control+c");
	expect(await clipboard()).toBe("selected");

	await page.evaluate(() => getSelection()!.removeAllRanges());
	await page.keyboard.press("Control+c");
	await expect(page.getByText("Tooltip values copied")).toBeVisible();
	expect(await clipboard()).toMatch(
		/^Time: \d+\nSine: -?[\d.]+\nGrowth: [\d.]+$/,
	);
});

test("the crosshair marks the samples it reads", async ({ page }) => {
	/** The colours on the crosshair's canvas, except the see-through ones. */
	const colors = () =>
		page.evaluate(() => {
			const canvas = [...document.querySelectorAll("canvas")].at(-1)!;
			const { width, height } = canvas;
			const { data } = canvas.getContext("2d")!.getImageData(0, 0, width, height);
			const seen = new Set<string>();
			for (let i = 0; i < data.length; i += 4)
				if (data[i + 3] === 255) seen.add(data.subarray(i, i + 3).join());
			return seen.size;
		});
	await page.mouse.move(...(await at(page, 0.5, 0.5)));
	await expect(page.locator(".chart-tooltip")).toBeVisible();
	expect(await colors()).toBeGreaterThan(1);
	await page.mouse.move(...(await at(page, 1.1, 0.5)));
	await expect(page.locator(".chart-tooltip")).toBeHidden();
	await expect.poll(colors).toBe(0);
});

test("the legend shortens long names", async ({ page }) => {
	await deleteData(page);
	const name = "Population at the end of the year, carried forward from census";
	await importCsv(
		page,
		"long.csv",
		`t,"${name}"\n1,2\n2,3\n3,5`,
		/1 data series/,
	);

	const legend = page.getByRole("region", { name: "Chart Legend" });
	const box = await legend.boundingBox();
	const entry = await legend.getByRole("button").boundingBox();
	expect(entry?.width).toBeLessThanOrEqual(box?.width ?? 0);
});

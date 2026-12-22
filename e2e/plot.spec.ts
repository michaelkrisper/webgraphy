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

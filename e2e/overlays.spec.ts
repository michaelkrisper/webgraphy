import { expect, test, type Page } from "@playwright/test";
import { chartLabel, emptyApp, importFixture } from "./helpers";

/** What lies over the page while the data below it changes. */

const undo = (page: Page) => page.keyboard.press("Control+z");
const popover = (page: Page) => page.locator("[popover]");

test.beforeEach(async ({ page }) => {
	await emptyApp(page);
	await importFixture(page);
});

test("a popover closes when an undo removes what it belongs to", async ({
	page,
}) => {
	await page.getByRole("button", { name: "Select Y axis" }).first().click();
	await expect(popover(page)).toBeVisible();
	await undo(page);
	await expect.poll(() => chartLabel(page)).toMatch(/Empty chart/);
	await expect(popover(page)).toHaveCount(0);
	// The keyboard belongs to the app again.
	await page.keyboard.press("?");
	await expect(page.getByRole("dialog")).toBeVisible();
});

test("a double click opens a dialog once", async ({ page }) => {
	for (const name of ["Help", "View Data", "Calculated Column"]) {
		await page.getByRole("button", { name }).first().dblclick();
		await expect(page.locator("dialog")).toHaveCount(1);
		await page.keyboard.press("Escape");
		await expect(page.locator("dialog")).toHaveCount(0);
	}
});

test("the data table follows an undo", async ({ page }) => {
	await page.getByRole("button", { name: "View Data" }).click();
	const dialog = page.getByRole("dialog");
	await expect(dialog.getByRole("table").first()).toBeVisible();
	await undo(page);
	await expect(dialog).toContainText("No data series are displayed.");
});

test("a second Ctrl+S waits for the first", async ({ page }) => {
	await page.evaluate(() => {
		const calls: true[] = [];
		Object.assign(window, {
			calls,
			showSaveFilePicker: () => {
				calls.push(true);
				return new Promise(() => {});
			},
		});
	});
	const picked = () =>
		page.evaluate(() => (window as unknown as { calls: true[] }).calls.length);
	await page.keyboard.press("Control+s");
	await expect.poll(picked).toBe(1);
	await page.keyboard.press("Control+s");
	await page.keyboard.press("?");
	await expect(page.getByRole("dialog")).toBeVisible();
	expect(await picked()).toBe(1);
});

test("a half-typed colour survives the pointer on a swatch", async ({
	page,
}) => {
	await page.getByRole("button", { name: /style/i }).first().click();
	const hex = page.getByRole("textbox", { name: "Hex color value" });
	await hex.fill("#12");
	await page.getByRole("button", { name: "Color #000000" }).first().hover();
	await expect(hex).toHaveValue("#000000");
	await page.mouse.move(2, 2);
	await expect(hex).toHaveValue("#12");
});

test("Enter does not close the shortcuts right away", async ({ page }) => {
	await page.keyboard.press("?");
	const dialog = page.getByRole("dialog");
	await expect(dialog).toBeVisible();
	await page.keyboard.press("Enter");
	await expect(dialog).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(dialog).toHaveCount(0);
});

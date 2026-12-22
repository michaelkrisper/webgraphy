import { expect, test } from "@playwright/test";
import { emptyApp, plotCanvas } from "./helpers";

test("starts offline once installed", async ({ page, context }) => {
	const { errors } = await emptyApp(page);
	await expect(page.getByText("Ready to work offline")).toBeVisible();

	await context.setOffline(true);
	await page.reload();
	await expect(plotCanvas(page)).toBeVisible();
	expect(
		await page.evaluate(() => navigator.serviceWorker.controller !== null),
	).toBe(true);
	expect(errors).toEqual([]);
});

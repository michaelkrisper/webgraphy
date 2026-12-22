import { expect, test, type Page } from "@playwright/test";
import { chooseFile, emptyApp, fixtureCsv, importFixture } from "./helpers";

/**
 * Every control says what it is called and what it does. Walks through the
 * whole interface, so a new dialog or menu belongs in here.
 */

/** Controls on screen that lack a name or an `aria-description`. */
function silentControls(page: Page): Promise<string[]> {
	return page.evaluate(() => {
		const controls = document.querySelectorAll<HTMLElement>(
			'button, input, select, textarea, a[href], [role="button"], [tabindex="0"]',
		);
		const named = (el: HTMLElement) =>
			el.ariaLabel ||
			el.ariaLabelledByElements?.length ||
			(el as HTMLInputElement).labels?.length ||
			(!(el instanceof HTMLSelectElement) && el.textContent?.trim());
		return [...controls]
			.filter((el) => el.checkVisibility())
			.filter(
				(el) =>
					!named(el) ||
					// A title describes a control that has its name from elsewhere.
					!(
						el.ariaDescription ||
						el.ariaDescribedByElements?.length ||
						(el.title && el.title !== el.ariaLabel)
					),
			)
			.map((el) => el.outerHTML.slice(0, 200));
	});
}

const button = (page: Page, name: string | RegExp) =>
	page.getByRole("button", { name }).first();

test("every control has a name and a description", async ({ page }) => {
	const { errors } = await emptyApp(page);
	const check = async (where: string) =>
		expect.soft(await silentControls(page), where).toEqual([]);

	await check("empty workspace");
	await chooseFile(page, {
		name: "fixture.csv",
		mimeType: "text/csv",
		buffer: Buffer.from(fixtureCsv(), "utf8"),
	});
	await expect(page.getByRole("dialog")).toBeVisible();
	await check("import dialog");
	await page.keyboard.press("Escape");
	await expect(page.getByRole("dialog")).toHaveCount(0);

	await importFixture(page);
	await check("chart and sidebar");

	for (const popover of ["Series Style", "Session & Export"]) {
		await button(page, popover).click();
		await expect(page.locator("[popover]")).toBeVisible();
		await check(popover);
		await page.keyboard.press("Escape");
		await expect(page.locator("[popover]")).toHaveCount(0);
	}

	await button(page, "Session & Export").click();
	await button(page, /^Export image/).click();
	await expect(page.getByRole("dialog")).toBeVisible();
	await check("image export");
	await page.keyboard.press("Escape");

	for (const dialog of ["Help", "View Data", "Add Calculated Column"]) {
		await button(page, dialog).click();
		await expect(page.locator("dialog[open]")).toBeVisible();
		await check(dialog);
		await page.keyboard.press("Escape");
		await expect(page.locator("dialog[open]")).toHaveCount(0);
	}

	await page.keyboard.press("?");
	await expect(page.locator("dialog[open]")).toBeVisible();
	await check("keyboard shortcuts");
	await page.keyboard.press("Escape");

	expect(errors, `page errors: ${errors.join(" | ")}`).toEqual([]);
});

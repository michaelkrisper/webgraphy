import { expect, type Page } from "@playwright/test";

/** Shared by the workflow specs (import.spec.ts, workspace.spec.ts). */

export const plotCanvas = (page: Page) =>
	page.locator('.plot-area canvas[role="img"]');

/** The plot's accessible name: series names plus the axis ranges. */
export async function chartLabel(page: Page): Promise<string> {
	return (await plotCanvas(page).getAttribute("aria-label")) ?? "";
}

/** Small deterministic CSV with strictly positive values (log-scale safe). */
export function fixtureCsv(rows = 200): string {
	const lines = ["Time,Sine,Growth"];
	for (let i = 0; i < rows; i++) {
		const sine = (Math.sin(i * 0.1) * 100).toFixed(4);
		const growth = Math.exp(i * 0.02).toFixed(4);
		lines.push(`${i},${sine},${growth}`);
	}
	return lines.join("\n");
}

/**
 * Removes the File System Access pickers: a native picker cannot be driven
 * headless, file inputs and downloads can. Call before the page loads.
 */
export async function withoutPickers(page: Page) {
	await page.addInitScript(() => {
		const w = window as unknown as Record<string, unknown>;
		delete w.showSaveFilePicker;
		delete w.showOpenFilePicker;
	});
}

/**
 * Starts from an empty workspace, not the random demo data. The reset runs
 * only on the first navigation of the tab, so a later `page.reload()` sees
 * whatever the app persisted.
 */
export async function emptyApp(page: Page) {
	const errors: string[] = [];
	page.on("pageerror", (err) => errors.push(String(err)));
	await withoutPickers(page);
	await page.addInitScript(() => {
		if (sessionStorage.getItem("e2e-reset")) return;
		sessionStorage.setItem("e2e-reset", "1");
		indexedDB.deleteDatabase("webgraphy-db");
		localStorage.clear();
		localStorage.setItem("webgraphy-cleared", "1");
	});
	await page.goto("/");
	await expect(plotCanvas(page)).toHaveAttribute("aria-label", /Empty chart/);
	return { errors };
}

/**
 * Opens files as the user does. The import dialog comes next for data, the
 * "Open session?" question for a session.
 */
export async function chooseFile(
	page: Page,
	...files: { name: string; mimeType: string; buffer: Buffer }[]
) {
	const chooser = page.waitForEvent("filechooser");
	await page.getByRole("button", { name: "Import Data Source" }).click();
	await (await chooser).setFiles(files);
}

/** Confirms the import dialog with its default settings. */
export async function confirmImport(page: Page) {
	// Exact name: "Import Data Source" in the header also matches loosely.
	await page.getByRole("button", { name: "Import Data", exact: true }).click();
}

/** Imports a CSV with default settings and waits for `plotted` in the label. */
export async function importCsv(
	page: Page,
	name: string,
	csv: string,
	plotted: RegExp,
) {
	await chooseFile(page, {
		name,
		mimeType: "text/csv",
		buffer: Buffer.from(csv, "utf8"),
	});
	await confirmImport(page);
	await expect(plotCanvas(page)).toHaveAttribute("aria-label", plotted);
}

/** Imports `fixtureCsv()` and waits for both of its series to be plotted. */
export function importFixture(page: Page) {
	return importCsv(
		page,
		"fixture.csv",
		fixtureCsv(),
		/2 data series: Sine, Growth\./,
	);
}

/** The sidebar row of the series plotting `column`. */
export function seriesRow(page: Page, column: string) {
	return page.locator(".sc-row").filter({
		has: page.getByRole("combobox", { name: `Y Column for ${column}` }),
	});
}

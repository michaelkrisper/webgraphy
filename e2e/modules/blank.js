import { test as base } from "@playwright/test";

/**
 * Tests of single modules in a real browser, for what Node does not have:
 * IndexedDB, WebGL, canvas, clipboard, files. The browser runs the sources as
 * they are, so `page.evaluate` imports the module it needs from the site.
 * `page` is an empty page of the site's origin; the app does not run on it.
 */
export const test = base.extend({
	context: async ({ context }, use) => {
		await context.route("**/blank.html", (route) =>
			route.fulfill({
				contentType: "text/html",
				body: "<!doctype html><title>Blank</title>",
			}),
		);
		await use(context);
	},
	page: async ({ page }, use) => {
		await page.goto("/blank.html");
		await use(page);
	},
});
export { expect } from "@playwright/test";

/** The toasts on `page`: kind, text and the label of the button. */
export const toasts = (page) =>
	page.evaluate(async () => {
		const { notificationStore } = await import("/src/store/notificationStore.js");
		return notificationStore
			.getState()
			.notifications.map((n) => [n.kind, n.message, n.action?.label ?? ""]);
	});

/** Presses the button of the newest toast. */
export const pressToast = (page) =>
	page.evaluate(async () => {
		const { notificationStore } = await import("/src/store/notificationStore.js");
		notificationStore.getState().notifications.at(-1).action.onAction();
	});

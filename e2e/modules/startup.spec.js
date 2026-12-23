import { expect, pressToast, test, toasts } from "./blank.js";

/** What the page sets up once at its start, apart from the interface. */

test.describe("service worker", () => {
	/**
	 * Registers with a browser whose service workers the test drives itself:
	 * `deploy()` installs a new version, `activate()` lets it take over.
	 */
	const register = (page, state = {}) =>
		page.evaluate(async (state) => {
			class FakeWorker extends EventTarget {
				state = "installing";
				messages = [];
				postMessage(message) {
					this.messages.push(message);
				}
			}
			const registration = Object.assign(new EventTarget(), {
				installing: null,
				waiting: state.waiting ? new FakeWorker() : null,
				active: state.first ? null : new FakeWorker(),
				checks: 0,
				async update() {
					this.checks++;
				},
			});
			const container = Object.assign(new EventTarget(), {
				async register(url) {
					if (state.refused) throw new Error("refused");
					window.registered = url;
					return registration;
				},
			});
			Object.defineProperty(navigator, "serviceWorker", { value: container });
			window.registration = registration;
			window.deploy = () => {
				const worker = new FakeWorker();
				registration.installing = worker;
				registration.dispatchEvent(new Event("updatefound"));
				Object.assign(registration, { installing: null, waiting: worker });
				worker.state = "installed";
				worker.dispatchEvent(new Event("statechange"));
			};
			window.activate = () => {
				registration.waiting = null;
				container.dispatchEvent(new Event("controllerchange"));
			};
			const { registerServiceWorker } = await import(
				"/src/registerServiceWorker.js"
			);
			await registerServiceWorker();
		}, state);
	const NEW_VERSION = ["info", "A new version is available", "Reload"];

	test("tells when the app is ready to work offline", async ({ page }) => {
		await register(page, { first: true });
		expect(await page.evaluate(() => window.registered)).toBe("./sw.js");
		await page.evaluate(() => window.deploy());
		expect(await toasts(page)).toEqual([
			["success", "Ready to work offline", ""],
		]);
	});

	test("a new version waits for the user, who loses nothing", async ({
		page,
	}) => {
		await register(page);
		await page.evaluate(() => window.deploy());
		expect(await toasts(page)).toEqual([NEW_VERSION]);

		// Something that is not saved yet.
		await page.evaluate(async () => {
			const { graphStore } = await import("/src/store/graphStore.js");
			graphStore.setState({ isLoaded: true });
			graphStore.getState().setLegendVisible(false);
		});
		await pressToast(page);
		await expect
			.poll(() => page.evaluate(() => window.registration.waiting.messages))
			.toEqual([{ type: "SKIP_WAITING" }]);
		await Promise.all([
			page.waitForEvent("load"),
			page.evaluate(() => window.activate()),
		]);
		const saved = await page.evaluate(async () => {
			const { persistence } = await import("/src/services/persistence.js");
			return persistence.loadAppState();
		});
		expect(saved.legendVisible).toBe(false);
	});

	test("offers one that was waiting already", async ({ page }) => {
		await register(page, { waiting: true });
		expect(await toasts(page)).toEqual([NEW_VERSION]);
	});

	test("just reloads when another tab has switched", async ({ page }) => {
		await register(page);
		await page.evaluate(() => window.deploy());
		await page.evaluate(() => {
			window.registration.waiting = null;
		});
		await Promise.all([page.waitForEvent("load"), pressToast(page)]);
	});

	test("looks for a new version every hour, if online", async ({
		page,
		context,
	}) => {
		await page.clock.install();
		await register(page);
		const checks = () => page.evaluate(() => window.registration.checks);
		await page.clock.runFor("02:00:00");
		expect(await checks()).toBe(2);
		await context.setOffline(true);
		await page.clock.runFor("02:00:00");
		expect(await checks()).toBe(2);
	});

	test("does without where it is refused", async ({ page }) => {
		await register(page, { refused: true });
		expect(await toasts(page)).toEqual([]);
	});
});

test("an error nobody caught is shown, noise is not", async ({ page }) => {
	await page.evaluate(async () => {
		const { installGlobalErrorHandlers, markErrorReported } = await import(
			"/src/services/globalErrors.js"
		);
		installGlobalErrorHandlers();
		const told = new Error("told already");
		markErrorReported(told);
		for (const error of [
			new Error("late"),
			new DOMException("stopped", "AbortError"),
			told,
			undefined,
		])
			Promise.reject(error);
		setTimeout(() => {
			throw new Error("thrown");
		});
		dispatchEvent(
			new ErrorEvent("error", {
				message: "ResizeObserver loop completed with undelivered notifications.",
			}),
		);
		dispatchEvent(
			new ErrorEvent("error", {
				message: "theirs",
				filename: "chrome-extension://abc/x.js",
			}),
		);
		import("/src/gone.js");
	});
	await expect
		.poll(async () => (await toasts(page)).map(([, ...toast]) => toast).sort())
		.toEqual([
			[expect.stringMatching(/^Part of WebGraphy failed to load/), "Reload"],
			["Something went wrong: late", ""],
			["Something went wrong: thrown", ""],
		]);
});

test("follows the wish for less motion", async ({ page }) => {
	const reduced = () =>
		page.evaluate(async () => {
			const { prefersReducedMotion } = await import("/src/utils/reducedMotion.js");
			return prefersReducedMotion();
		});
	await expect.poll(reduced).toBe(false);
	await page.emulateMedia({ reducedMotion: "reduce" });
	await expect.poll(reduced).toBe(true);
	await page.reload();
	expect(await reduced()).toBe(true);
});

test.describe("tools for an agent in the browser", () => {
	/** Offers the API at `place` and starts the app's side of it. */
	const start = (page, { place = "document", refuse } = {}) =>
		page.evaluate(
			async ([place, refuse]) => {
				window.tools = [];
				window[place].modelContext = {
					async registerTool(tool, { signal }) {
						if (tool.name === refuse) throw new Error("refused");
						window.tools.push({ name: tool.name, signal });
					},
				};
				const { startWebMcp } = await import("/src/services/webmcp/detect.js");
				const { graphStore } = await import("/src/store/graphStore.js");
				startWebMcp();
				await import("/src/services/webmcp/register.js");
				window.load = () => graphStore.setState({ isLoaded: true });
			},
			[place, refuse],
		);
	/** The names of the tools that can be called now. */
	const offered = (page) =>
		page.evaluate(() =>
			window.tools.filter((t) => !t.signal.aborted).map((t) => t.name),
		);

	for (const place of ["document", "navigator"])
		test(`are there once the data is, on ${place}`, async ({ page }) => {
			await start(page, { place });
			expect(await offered(page)).toEqual([]);
			await page.evaluate(() => window.load());
			const names = await offered(page);
			expect(names).toContain("get_workspace");
			expect(names).toHaveLength(11);
		});

	test("go with the page and come back with it", async ({ page }) => {
		await start(page);
		await page.evaluate(() => window.load());
		await page.evaluate(() => dispatchEvent(new PageTransitionEvent("pagehide")));
		expect(await offered(page)).toEqual([]);
		const show = (persisted) =>
			page.evaluate(
				(persisted) =>
					dispatchEvent(new PageTransitionEvent("pageshow", { persisted })),
				persisted,
			);
		await show(false);
		expect(await offered(page)).toEqual([]);
		await show(true);
		await show(true);
		expect(await offered(page)).toHaveLength(11);
	});

	test("are all there or none", async ({ page }) => {
		await start(page, { refuse: "undo" });
		await page.evaluate(() => window.load());
		await expect.poll(() => offered(page)).toEqual([]);
	});
});

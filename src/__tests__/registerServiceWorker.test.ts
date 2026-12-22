// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { notificationStore } from "../store/notificationStore";

const flushPendingSaves = vi.fn().mockResolvedValue(undefined);
vi.mock("../store/graphStore", () => ({ flushPendingSaves }));
const site = vi.hoisted(() => ({ APP_VERSION: "1.2.3" }));
vi.mock("../version", () => site);

class FakeWorker extends EventTarget {
	state = "installing";
	postMessage = vi.fn();
	become(state: string) {
		this.state = state;
		this.dispatchEvent(new Event("statechange"));
	}
}

class FakeRegistration extends EventTarget {
	installing: FakeWorker | null = null;
	waiting: FakeWorker | null = null;
	active: FakeWorker | null = null;
	update = vi.fn().mockResolvedValue(undefined);
	/** Runs a new worker up to "installed". */
	deploy() {
		const worker = new FakeWorker();
		this.installing = worker;
		this.dispatchEvent(new Event("updatefound"));
		this.installing = null;
		this.waiting = worker;
		worker.become("installed");
		return worker;
	}
}

const toasts = () => notificationStore.getState().notifications;
const reload = vi.fn();

describe("registerServiceWorker", () => {
	let registration: FakeRegistration;
	let container: EventTarget & { register: ReturnType<typeof vi.fn> };

	beforeEach(() => {
		vi.useFakeTimers();
		vi.clearAllMocks();
		vi.stubGlobal("location", { reload });
		notificationStore.setState({ notifications: [] });
		registration = new FakeRegistration();
		container = Object.assign(new EventTarget(), {
			register: vi.fn().mockResolvedValue(registration),
		});
		Object.defineProperty(navigator, "serviceWorker", {
			value: container,
			configurable: true,
		});
	});

	afterEach(() => {
		Reflect.deleteProperty(navigator, "serviceWorker");
		vi.unstubAllGlobals();
		vi.useRealTimers();
	});

	/** A fresh module, as in a newly opened tab. */
	async function register() {
		vi.resetModules();
		const store = await import("../store/notificationStore");
		const module = await import("../registerServiceWorker");
		await module.registerServiceWorker();
		return {
			interval: module.UPDATE_CHECK_INTERVAL_MS,
			toasts: () => store.notificationStore.getState().notifications,
		};
	}

	it("does nothing without service worker support or in development", async () => {
		site.APP_VERSION = "dev";
		await register();
		expect(container.register).not.toHaveBeenCalled();
		site.APP_VERSION = "1.2.3";
		Reflect.deleteProperty(navigator, "serviceWorker");
		await expect(register()).resolves.toBeDefined();
	});

	it("survives a failed registration", async () => {
		container.register.mockRejectedValue(new Error("denied"));
		await register();
		expect(toasts()).toEqual([]);
	});

	it("announces offline readiness after the first install", async () => {
		const worker = new FakeWorker();
		registration.installing = worker;
		const tab = await register();
		// The browser may report the same worker once more.
		registration.dispatchEvent(new Event("updatefound"));
		worker.become("installed");
		expect(tab.toasts()).toMatchObject([
			{ kind: "success", message: "Ready to work offline" },
		]);
	});

	it("offers a reload that saves first, then switches versions", async () => {
		registration.active = new FakeWorker();
		const tab = await register();
		const worker = registration.deploy();
		expect(tab.toasts()).toMatchObject([
			{
				kind: "info",
				message: "A new version is available",
				durationMs: Infinity,
			},
		]);
		expect(worker.postMessage).not.toHaveBeenCalled();

		let saved = () => {};
		flushPendingSaves.mockReturnValueOnce(
			new Promise<void>((resolve) => {
				saved = resolve;
			}),
		);
		tab.toasts()[0].action?.onAction();
		await vi.advanceTimersByTimeAsync(1);
		expect(worker.postMessage).not.toHaveBeenCalled();
		saved();
		await vi.advanceTimersByTimeAsync(1);
		expect(worker.postMessage).toHaveBeenCalledWith({ type: "SKIP_WAITING" });
		expect(reload).not.toHaveBeenCalled();
		container.dispatchEvent(new Event("controllerchange"));
		expect(reload).toHaveBeenCalledOnce();
	});

	it("still switches when saving fails", async () => {
		registration.active = new FakeWorker();
		registration.waiting = new FakeWorker();
		const tab = await register();
		flushPendingSaves.mockRejectedValueOnce(new Error("quota"));
		tab.toasts()[0].action?.onAction();
		await vi.advanceTimersByTimeAsync(1);
		expect(registration.waiting.postMessage).toHaveBeenCalled();
	});

	it("just reloads when the new version is active already", async () => {
		registration.active = new FakeWorker();
		const tab = await register();
		registration.deploy();
		registration.waiting = null;
		tab.toasts()[0].action?.onAction();
		await vi.advanceTimersByTimeAsync(1);
		expect(reload).toHaveBeenCalledOnce();
	});

	it("checks for updates hourly while online", async () => {
		const { interval } = await register();
		vi.advanceTimersByTime(interval - 1);
		expect(registration.update).not.toHaveBeenCalled();
		vi.advanceTimersByTime(1);
		expect(registration.update).toHaveBeenCalledTimes(1);

		const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
		vi.advanceTimersByTime(interval);
		expect(registration.update).toHaveBeenCalledTimes(1);
		online.mockRestore();
	});
});

// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { getModelContext, type ModelContext, startWebMcp } from "../detect";

const registerWebMcpTools = vi.fn();
vi.mock("../register", () => ({ registerWebMcpTools }));

const install = (target: object, value: unknown) =>
	Object.defineProperty(target, "modelContext", { value, configurable: true });

const fake = (): ModelContext => ({ registerTool: vi.fn() });

afterEach(() => {
	delete (document as { modelContext?: unknown }).modelContext;
	delete (navigator as { modelContext?: unknown }).modelContext;
	for (const m of document.head.querySelectorAll(
		'meta[http-equiv="origin-trial"]',
	))
		m.remove();

	registerWebMcpTools.mockClear();
});

describe("getModelContext", () => {
	it("is null without the API", () => {
		expect(getModelContext()).toBeNull();
	});

	it("prefers document.modelContext over the deprecated navigator one", () => {
		const doc = fake();
		install(document, doc);
		install(navigator, fake());
		expect(getModelContext()).toBe(doc);
	});

	it("falls back to navigator.modelContext", () => {
		const nav = fake();
		install(navigator, nav);
		expect(getModelContext()).toBe(nav);
	});

	it("ignores an object without registerTool", () => {
		install(document, { provideContext: vi.fn() });
		expect(getModelContext()).toBeNull();
	});
});

describe("startWebMcp", () => {
	it("loads nothing without the API", async () => {
		startWebMcp();
		await vi.dynamicImportSettled();
		expect(registerWebMcpTools).not.toHaveBeenCalled();
	});

	it("loads and registers the tools when the API exists", async () => {
		const mc = fake();
		install(document, mc);
		startWebMcp();
		await vi.dynamicImportSettled();
		await vi.waitFor(() => expect(registerWebMcpTools).toHaveBeenCalledWith(mc));
	});
});

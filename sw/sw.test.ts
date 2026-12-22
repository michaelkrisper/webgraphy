import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const SOURCE = readFileSync("sw/sw.js", "utf8");
const SCOPE = "https://app.test/";

class FakeCache {
	entries = new Map<string, Response>();
	match = async (url: string) => this.entries.get(url)?.clone();
	put = async (url: string, response: Response) =>
		void this.entries.set(url, response);
	keys = async () => [...this.entries.keys()].map((url) => ({ url }));
	delete = async (request: { url: string }) => this.entries.delete(request.url);
}

const hash = (body: string) =>
	createHash("sha256").update(body).digest("hex").slice(0, 16);

/** The browser around the worker: storage and network outlive each build. */
let stores: Map<string, FakeCache>;
let network: Map<string, string>;
const fetched: string[] = [];
const deleteDatabase = vi.fn();

const caches = {
	open: async (name: string) => {
		if (!stores.has(name)) stores.set(name, new FakeCache());
		return stores.get(name);
	},
	keys: async () => [...stores.keys()],
	delete: async (name: string) => stores.delete(name),
};

const fetchFake = async (input: string | { url: string }) => {
	const url = typeof input === "string" ? input : input.url;
	fetched.push(url.slice(SCOPE.length));
	const body = network.get(url.slice(SCOPE.length));
	if (network.size === 0) throw new TypeError("offline");
	return new Response(body ?? "", { status: body === undefined ? 404 : 200 });
};

function start(precache: [string, string][], onUse: string[] = []) {
	const handlers: Record<string, (event: unknown) => void> = {};
	const self = {
		registration: { scope: SCOPE },
		skipWaiting: vi.fn(),
		addEventListener: (type: string, fn: (event: unknown) => void) => {
			handlers[type] = fn;
		},
	};
	new Function(
		"self",
		"caches",
		"fetch",
		"indexedDB",
		"PRECACHE",
		"ON_USE",
		SOURCE,
	)(self, caches, fetchFake, { deleteDatabase }, precache, onUse);
	const lifecycle = async (type: string) => {
		let work: Promise<void> | undefined;
		handlers[type]({ waitUntil: (p: Promise<void>) => (work = p) });
		await work;
	};
	return {
		self,
		install: () => lifecycle("install"),
		activate: () => lifecycle("activate"),
		message: (data: unknown) => handlers.message({ data }),
		/** The body served, or null if the browser handles the request itself. */
		async get(path: string, init: { mode?: string; method?: string } = {}) {
			let answer: Promise<Response> | undefined;
			const request = { url: SCOPE + path, method: "GET", ...init };
			handlers.fetch({
				request,
				respondWith: (p: Promise<Response>) => (answer = p),
			});
			return answer ? (await answer).text() : null;
		},
	};
}

const goOffline = () => network.clear();

describe("service worker", () => {
	beforeEach(() => {
		stores = new Map();
		network = new Map([
			["index.html", "page 1"],
			["assets/a.js", "a"],
			["assets/excel.js", "excel"],
		]);
		fetched.length = 0;
		deleteDatabase.mockClear();
	});

	const first: [string, string][] = [
		["index.html", hash("page 1")],
		["assets/a.js", hash("a")],
	];

	it("serves the app offline once installed", async () => {
		const sw = start(first);
		await sw.install();
		await sw.activate();
		goOffline();
		expect(await sw.get("", { mode: "navigate" })).toBe("page 1");
		expect(await sw.get("?x=1#y", { mode: "navigate" })).toBe("page 1");
		expect(await sw.get("assets/a.js")).toBe("a");
	});

	it("leaves other requests to the browser", async () => {
		const sw = start(first);
		await sw.install();
		expect(await sw.get("other.json")).toBeNull();
		expect(await sw.get("assets/a.js", { method: "POST" })).toBeNull();
	});

	it("fails to install when a file is missing", async () => {
		const sw = start([...first, ["gone.js", "x"]]);
		await expect(sw.install()).rejects.toThrow("404");
	});

	it("fails to install when a deploy is only half done", async () => {
		const next = start([["index.html", hash("page 2")]]);
		await expect(next.install()).rejects.toThrow("not of this build");
		network.set("index.html", "page 2");
		await next.install();
		expect(await next.get("", { mode: "navigate" })).toBe("page 2");
	});

	it("downloads only what changed and keeps the old build until activated", async () => {
		const old = start(first);
		await old.install();
		await old.activate();
		network.set("index.html", "page 2");
		fetched.length = 0;

		const next = start([
			["index.html", hash("page 2")],
			["assets/a.js", hash("a")],
		]);
		await next.install();
		expect(fetched).toEqual(["index.html"]);
		expect(await old.get("", { mode: "navigate" })).toBe("page 1");

		await next.activate();
		goOffline();
		expect(await next.get("", { mode: "navigate" })).toBe("page 2");
		expect(await next.get("assets/a.js")).toBe("a");
		expect(stores.size).toBe(2);
	});

	it("keeps rarely used files from their first use, until a build drops them", async () => {
		const sw = start(first, ["assets/excel.js"]);
		await sw.install();
		expect(fetched).not.toContain("assets/excel.js");
		expect(await sw.get("assets/excel.js")).toBe("excel");
		network.delete("assets/excel.js");
		expect(await sw.get("assets/excel.js")).toBe("excel");

		await start(first, ["assets/excel.js"]).activate();
		expect(stores.get("webgraphy-on-use")?.entries.size).toBe(1);
		await start(first, ["assets/excel-2.js"]).activate();
		expect(stores.get("webgraphy-on-use")?.entries.size).toBe(0);
	});

	it("does not keep a failed download", async () => {
		const sw = start(first, ["assets/missing.js"]);
		await sw.get("assets/missing.js");
		expect(stores.get("webgraphy-on-use")?.entries.size).toBe(0);
	});

	it("clears what the Workbox-based predecessor left behind", async () => {
		await caches.open("workbox-precache-v2-https://app.test/");
		await caches.open("webgraphy-theme-fonts");
		const sw = start(first);
		await sw.install();
		await sw.activate();
		expect([...stores.keys()].sort()).toEqual([
			expect.stringMatching(/^webgraphy-app-[0-9a-f]{16}$/),
			"webgraphy-on-use",
		]);
		expect(deleteDatabase).toHaveBeenCalledWith("workbox-expiration");
	});

	it("takes over only when told to", () => {
		const sw = start(first);
		sw.message({ type: "other" });
		expect(sw.self.skipWaiting).not.toHaveBeenCalled();
		sw.message({ type: "SKIP_WAITING" });
		expect(sw.self.skipWaiting).toHaveBeenCalledOnce();
	});
});

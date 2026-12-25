import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { beforeEach, describe, it, mock } from "node:test";

const SOURCE = readFileSync("sw/sw.js", "utf8");
const SCOPE = "https://app.test/";

class FakeCache {
	entries = new Map();
	match = async (url) => this.entries.get(url)?.clone();
	put = async (url, response) => void this.entries.set(url, response);
	keys = async () => [...this.entries.keys()].map((url) => ({ url }));
	delete = async (request) => this.entries.delete(request.url);
}

const hash = (body) =>
	createHash("sha256").update(body).digest("hex").slice(0, 16);

/** The browser around the worker: storage and network outlive each build. */
let stores;
let network;
const fetched = [];
const deleteDatabase = mock.fn();

const caches = {
	open: async (name) => {
		if (!stores.has(name)) stores.set(name, new FakeCache());
		return stores.get(name);
	},
	keys: async () => [...stores.keys()],
	delete: async (name) => stores.delete(name),
};

const fetchFake = async (input) => {
	const url = typeof input === "string" ? input : input.url;
	fetched.push(url.slice(SCOPE.length));
	const body = network.get(url.slice(SCOPE.length));
	if (network.size === 0) throw new TypeError("offline");
	return new Response(body ?? "", { status: body === undefined ? 404 : 200 });
};

function start(precache, onUse = []) {
	const handlers = {};
	const addRoutes = mock.fn();
	const self = {
		registration: { scope: SCOPE },
		skipWaiting: mock.fn(),
		addEventListener: (type, fn) => {
			handlers[type] = fn;
		},
	};
	new Function(
		"self",
		"caches",
		"fetch",
		"indexedDB",
		"BUILD",
		"PRECACHE",
		"ON_USE",
		SOURCE,
	)(
		self,
		caches,
		fetchFake,
		{ deleteDatabase },
		hash(JSON.stringify(precache)),
		precache,
		onUse,
	);
	const lifecycle = async (type) => {
		let work;
		handlers[type]({ waitUntil: (p) => (work = p), addRoutes });
		await work;
	};
	return {
		self,
		addRoutes,
		install: () => lifecycle("install"),
		activate: () => lifecycle("activate"),
		message: (data) => handlers.message({ data }),
		/** The body served, or null if the browser handles the request itself. */
		async get(path, init = {}) {
			let answer;
			const request = { url: SCOPE + path, method: "GET", ...init };
			handlers.fetch({
				request,
				respondWith: (p) => (answer = p),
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
			["", "page 1"],
			["assets/a.js", "a"],
			["assets/excel.js", "excel"],
		]);
		fetched.length = 0;
		deleteDatabase.mock.resetCalls();
	});

	const first = [
		["", hash("page 1")],
		["assets/a.js", hash("a")],
	];

	it("serves the app offline once installed", async () => {
		const sw = start(first);
		await sw.install();
		await sw.activate();
		goOffline();
		assert.equal(await sw.get("", { mode: "navigate" }), "page 1");
		assert.equal(await sw.get("?x=1#y", { mode: "navigate" }), "page 1");
		assert.equal(await sw.get("assets/a.js"), "a");
	});

	it("lets the browser take the start from the cache of the build", async () => {
		const sw = start(first);
		await sw.install();
		const [routes] = sw.addRoutes.mock.calls[0].arguments;
		assert.deepEqual(
			routes.map(({ condition }) => condition.urlPattern),
			[{ pathname: "/src/*" }, { pathname: "/", search: "" }],
		);
		for (const { source } of routes) {
			const cache = stores.get(source.cacheName);
			assert.equal(await (await cache.match(SCOPE)).text(), "page 1");
		}
	});

	it("leaves other requests to the browser", async () => {
		const sw = start(first);
		await sw.install();
		assert.equal(await sw.get("other.json"), null);
		assert.equal(await sw.get("assets/a.js", { method: "POST" }), null);
	});

	it("fails to install when a file is missing", async () => {
		const sw = start([...first, ["gone.js", "x"]]);
		await assert.rejects(sw.install(), /404/);
	});

	it("fails to install when a deploy is only half done", async () => {
		const next = start([["", hash("page 2")]]);
		await assert.rejects(next.install(), /not of this build/);
		network.set("", "page 2");
		await next.install();
		assert.equal(await next.get("", { mode: "navigate" }), "page 2");
	});

	it("downloads only what changed and keeps the old build until activated", async () => {
		const old = start(first);
		await old.install();
		await old.activate();
		network.set("", "page 2");
		fetched.length = 0;

		const next = start([
			["", hash("page 2")],
			["assets/a.js", hash("a")],
		]);
		await next.install();
		assert.deepEqual(fetched, [""]);
		assert.equal(await old.get("", { mode: "navigate" }), "page 1");

		await next.activate();
		goOffline();
		assert.equal(await next.get("", { mode: "navigate" }), "page 2");
		assert.equal(await next.get("assets/a.js"), "a");
		assert.equal(stores.size, 2);
	});

	it("keeps rarely used files from their first use, until a build drops them", async () => {
		const sw = start(first, ["assets/excel.js"]);
		await sw.install();
		assert.ok(!fetched.includes("assets/excel.js"));
		assert.equal(await sw.get("assets/excel.js"), "excel");
		network.delete("assets/excel.js");
		assert.equal(await sw.get("assets/excel.js"), "excel");

		await start(first, ["assets/excel.js"]).activate();
		assert.equal(stores.get("webgraphy-on-use")?.entries.size, 1);
		await start(first, ["assets/excel-2.js"]).activate();
		assert.equal(stores.get("webgraphy-on-use")?.entries.size, 0);
	});

	it("does not keep a failed download", async () => {
		const sw = start(first, ["assets/missing.js"]);
		await sw.get("assets/missing.js");
		assert.equal(stores.get("webgraphy-on-use")?.entries.size, 0);
	});

	it("clears what the Workbox-based predecessor left behind", async () => {
		await caches.open("workbox-precache-v2-https://app.test/");
		await caches.open("webgraphy-theme-fonts");
		const sw = start(first);
		await sw.install();
		await sw.activate();
		const names = [...stores.keys()].sort();
		assert.match(names[0], /^webgraphy-app-[0-9a-f]{16}$/);
		assert.deepEqual(names.slice(1), ["webgraphy-on-use"]);
		assert.deepEqual(deleteDatabase.mock.calls[0].arguments, [
			"workbox-expiration",
		]);
	});

	it("takes over only when told to", () => {
		const sw = start(first);
		sw.message({ type: "other" });
		assert.equal(sw.self.skipWaiting.mock.callCount(), 0);
		sw.message({ type: "SKIP_WAITING" });
		assert.equal(sw.self.skipWaiting.mock.callCount(), 1);
	});
});

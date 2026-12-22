// The service worker: makes the app start offline and lets a deploy wait until
// the user reloads. Plain script; scripts/site.mjs prepends PRECACHE and ON_USE.

/* global PRECACHE, ON_USE */
// PRECACHE: [path, content hash] of every file fetched at install.
// ON_USE: paths of the big, rarely needed files, kept from their first use on.

const PREFIX = "webgraphy-";
const APP_CACHE = `${PREFIX}app`;
const ON_USE_CACHE = `${PREFIX}on-use`;
const HASH_HEADER = "x-content-hash";

const urlOf = (path) => new URL(path, self.registration.scope).href;
const precached = new Map(PRECACHE.map(([path, hash]) => [urlOf(path), hash]));
const onUse = new Set(ON_USE.map(urlOf));

/** As scripts/site.mjs computes it. */
async function hashOf(bytes) {
	const digest = await crypto.subtle.digest("SHA-256", bytes);
	return new Uint8Array(digest, 0, 8).toHex();
}

// Each build fills a cache of its own, so a waiting update never touches the
// files the running version still loads.
const BUILD = PRECACHE.map(([path, hash]) => path + hash).join();
let buildCacheName;
async function buildCache() {
	buildCacheName ??= `${APP_CACHE}-${await hashOf(new TextEncoder().encode(BUILD))}`;
	return caches.open(buildCacheName);
}

/** A copy that carries its hash, so the next build can take it over. */
async function stamped(response, hash) {
	const body = await response.arrayBuffer();
	// In the middle of a deploy the server may still hand out the old file. The
	// install fails then and the browser tries again later.
	if ((await hashOf(body)) !== hash)
		throw new Error(`${response.url} is not of this build`);
	const headers = new Headers(response.headers);
	headers.set(HASH_HEADER, hash);
	// The body arrives decoded; and a rebuilt response has no `redirected`
	// flag, with which browsers refuse to answer a navigation.
	headers.delete("content-encoding");
	headers.delete("content-length");
	return new Response(body, { headers });
}

async function install() {
	const cache = await buildCache();
	const older = [];
	for (const name of await caches.keys())
		if (name.startsWith(APP_CACHE) && name !== buildCacheName)
			older.push(await caches.open(name));

	await Promise.all(
		Array.from(precached, async ([url, hash]) => {
			if (await cache.match(url)) return;
			for (const old of older) {
				const kept = await old.match(url);
				if (kept?.headers.get(HASH_HEADER) === hash) return cache.put(url, kept);
			}
			const response = await fetch(url, { cache: "no-cache" });
			if (!response.ok) throw new Error(`${response.status} for ${url}`);
			await cache.put(url, await stamped(response, hash));
		}),
	);
}

async function activate() {
	await buildCache();
	for (const name of await caches.keys())
		if (name !== buildCacheName && name !== ON_USE_CACHE)
			await caches.delete(name);
	// A font that changes needs a new name: these are never fetched twice.
	const cache = await caches.open(ON_USE_CACHE);
	for (const request of await cache.keys())
		if (!onUse.has(request.url)) await cache.delete(request);
	// Bookkeeping of the Workbox-based service worker this one replaced.
	indexedDB.deleteDatabase("workbox-expiration");
}

async function fromBuild(url, request) {
	const cache = await buildCache();
	return (await cache.match(url)) ?? fetch(request);
}

async function keepOnUse(url, request) {
	const cache = await caches.open(ON_USE_CACHE);
	const kept = await cache.match(url);
	if (kept) return kept;
	const response = await fetch(request);
	// A full disk must not cost the user the file itself.
	if (response.ok) await cache.put(url, response.clone()).catch(() => {});
	return response;
}

self.addEventListener("install", (event) => event.waitUntil(install()));
self.addEventListener("activate", (event) => event.waitUntil(activate()));
self.addEventListener("message", (event) => {
	if (event.data?.type === "SKIP_WAITING") self.skipWaiting();
});
self.addEventListener("fetch", (event) => {
	const { request } = event;
	if (request.method !== "GET") return;
	const url = request.url.replace(/[?#].*$/, "");
	if (precached.has(url)) event.respondWith(fromBuild(url, request));
	else if (request.mode === "navigate")
		event.respondWith(fromBuild(urlOf("index.html"), request));
	else if (onUse.has(url)) event.respondWith(keepOnUse(url, request));
});

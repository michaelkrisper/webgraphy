#!/usr/bin/env node
/**
 * A small web server for this machine only. Looks for a file in each of the
 * folders in turn.
 *
 *   node scripts/serve.mjs [--port=5173] <folder>...
 */

import { createReadStream, statSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { parseArgs } from "node:util";

/** @type {Record<string, string>} */
const TYPES = {
	".css": "text/css",
	".html": "text/html; charset=utf-8",
	".js": "text/javascript",
	".png": "image/png",
	".svg": "image/svg+xml",
	".webmanifest": "application/manifest+json",
	".woff2": "font/woff2",
};

const { values, positionals } = parseArgs({
	allowPositionals: true,
	options: { port: { type: "string", default: "5173" } },
});
const folders = positionals.map((folder) => path.resolve(folder));

/** @param {string} url */
function find(url) {
	const { pathname } = new URL(url, "http://localhost");
	// Joined to "/" first, so ".." cannot lead out of the folder.
	const name = path.join("/", decodeURIComponent(pathname));
	return folders
		.map((folder) => path.join(folder, name === "/" ? "index.html" : name))
		.find((file) => statSync(file, { throwIfNoEntry: false })?.isFile());
}

createServer((request, response) => {
	const file = find(request.url ?? "/");
	if (!file) {
		response.writeHead(404).end();
		return;
	}
	response.writeHead(200, {
		"Cache-Control": "no-cache",
		"Content-Type": TYPES[path.extname(file)] ?? "application/octet-stream",
	});
	createReadStream(file).pipe(response);
}).listen(Number(values.port), "localhost", () =>
	console.log(`http://localhost:${values.port}/`),
);

#!/usr/bin/env node
/**
 * Puts the site together in dist/: the sources as they are, plus what only a
 * finished set of files can tell — the version, the list of modules the page
 * starts with, and the files the service worker keeps.
 *
 *   node scripts/site.mjs [folder]
 */

import { createHash } from "node:crypto";
import {
	cpSync,
	existsSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import path from "node:path";
import { resolveAppVersion } from "./appVersion.mjs";

const ROOT = path.join(import.meta.dirname, "..");

/** Read only by the operating system's install dialog, or by nobody. */
const NOT_CACHED = /^(pwa-maskable-|screenshot-)|LICENSE/;
/** Fonts of all but the default themes: kept from their first use on instead
 * of being downloaded at install. */
const CACHED_ON_USE = /^fonts\/(?!ibm-plex-)/;

/** Imports that are loaded together with the module. */
const STATIC_IMPORT = /^(?:import|export)\b(?:[^;"]*\bfrom)?\s*"([^"]+)";/gm;
/** Everything else a source refers to by path. */
const OTHER_REFERENCE =
	/\bimport\(\s*"([^"]+)"|\bnew URL\(\s*"([^"]+)"|\burl\("([^"]+)"\)/g;

/** The service worker computes it the same way. @param {string | Buffer} data */
const hash = (data) =>
	createHash("sha256").update(data).digest("hex").slice(0, 16);

/** @param {string} dir */
const filesIn = (dir) =>
	readdirSync(dir, { recursive: true, withFileTypes: true })
		.filter((entry) => entry.isFile())
		.map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name)))
		.map((file) => file.replaceAll("\\", "/"))
		.sort();

/**
 * @param {string} out
 * @param {{ version?: string, originTrialToken?: string }} [options]
 */
export function buildSite(
	out,
	{ version = resolveAppVersion(), originTrialToken } = {},
) {
	/** @param {string} file */
	const read = (file) => readFileSync(path.join(out, file), "utf8");
	/** @param {string} file @param {string} text */
	const write = (file, text) => writeFileSync(path.join(out, file), text);

	rmSync(out, { recursive: true, force: true });
	cpSync(path.join(ROOT, "public"), out, { recursive: true });
	cpSync(path.join(ROOT, "src"), path.join(out, "src"), {
		recursive: true,
		filter: (file) => !/__tests__|\.test\.js$/.test(file),
	});
	write("src/version.js", `export const APP_VERSION = "${version}";\n`);

	/**
	 * What a file refers to. A path that leads nowhere would only show once a
	 * user gets there.
	 * @param {string} file
	 * @param {RegExp} pattern
	 */
	const references = (file, pattern) =>
		Array.from(read(file).matchAll(pattern), (match) => {
			const to = match.slice(1).find(Boolean) ?? "";
			const target = path.posix.join(path.posix.dirname(file), to);
			if (!to.startsWith(".") || !existsSync(path.join(out, target)))
				throw new Error(`${file} refers to "${to}", which does not exist`);
			return target;
		});
	for (const file of filesIn(out))
		if (/\.(js|css)$/.test(file)) references(file, OTHER_REFERENCE);

	/**
	 * A module with everything it imports, directly or not.
	 * @param {string} file
	 * @param {Set<string>} [found]
	 */
	const withImports = (file, found = new Set()) => {
		if (found.has(file)) return found;
		found.add(file);
		for (const target of references(file, STATIC_IMPORT))
			withImports(target, found);
		return found;
	};
	// Named up front, or the browser would find the modules one level at a
	// time. A page has a list for that, a worker its own first lines.
	const start = withImports("src/main.js");
	for (const file of filesIn(out).filter((name) =>
		name.endsWith(".worker.js"),
	)) {
		const [, ...modules] = withImports(file);
		const imports = modules.map(
			(module) =>
				`import "./${path.posix.relative(path.dirname(file), module)}";\n`,
		);
		write(file, imports.join("") + read(file));
	}

	const page = readFileSync(path.join(ROOT, "index.html"), "utf8");
	for (const file of filesIn(out))
		if (file.endsWith(".css") && !page.includes(`"${file}"`))
			throw new Error(`index.html does not link ${file}`);
	const head = [
		originTrialToken &&
			`<meta http-equiv="origin-trial" content="${originTrialToken}">`,
		...Array.from(start, (file) => `<link rel="modulepreload" href="${file}">`),
	];
	write(
		"index.html",
		page.replace(
			"</head>",
			() => `${head.filter(Boolean).join("\n    ")}\n  </head>`,
		),
	);

	const files = filesIn(out).filter((file) => !NOT_CACHED.test(file));
	const precache = files
		.filter((file) => !CACHED_ON_USE.test(file))
		.map((file) => [
			// Under the address it is opened with.
			file === "index.html" ? "" : file,
			hash(readFileSync(path.join(out, file))),
		]);
	const onUse = files.filter((file) => CACHED_ON_USE.test(file));
	write(
		"sw.js",
		`const BUILD = "${hash(JSON.stringify([precache, onUse]))}";\n` +
			`const PRECACHE = ${JSON.stringify(precache)};\n` +
			`const ON_USE = ${JSON.stringify(onUse)};\n` +
			readFileSync(path.join(ROOT, "sw/sw.js"), "utf8"),
	);
	return { version, start: [...start], precache, onUse };
}

if (import.meta.main) {
	const out = process.argv[2] ?? path.join(ROOT, "dist");
	const site = buildSite(out, {
		originTrialToken: process.env.WEBMCP_OT_TOKEN,
	});
	console.log(
		`WebGraphy ${site.version} in ${out}: ${site.precache.length} files,` +
			` ${site.start.length} modules at the start.`,
	);
}

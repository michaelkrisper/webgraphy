import preact from "@preact/preset-vite";
import { visualizer } from "rollup-plugin-visualizer";
import { defineConfig } from "vitest/config";
import { resolveAppVersion } from "./appVersion.ts";
import { serviceWorker } from "./pwa.ts";

// Cross-origin isolation enables SharedArrayBuffer, which the render worker
// uses for the per-frame viewport handoff (falls back to postMessage without
// it). Safari lacks `credentialless` and simply stays on the fallback path. The
// production server sends no such headers, so production also uses the fallback.
const coiHeaders = {
	"Cross-Origin-Opener-Policy": "same-origin",
	"Cross-Origin-Embedder-Policy": "credentialless",
};

// https://vite.dev/config/
export default defineConfig({
	define: {
		__APP_VERSION__: JSON.stringify(resolveAppVersion()),
	},
	server: { headers: coiHeaders },
	preview: { headers: coiHeaders },
	plugins: [
		{
			name: "dev-csp-plugin",
			apply: "serve",
			transformIndexHtml(html) {
				return html
					.replace(/script-src 'self';/g, "script-src 'self' 'unsafe-inline';")
					.replace(/style-src 'self'/g, "style-src 'self' 'unsafe-inline'");
			},
		},
		// Preact behind React's API: aliases react and react-dom, subpaths
		// included, to preact/compat, so the sources keep importing "react".
		// Adds Prefresh HMR and Preact DevTools support in dev.
		preact(),
		// Opt-in bundle composition report: ANALYZE=1 npm run build
		...(process.env.ANALYZE
			? [
					visualizer({
						filename: "dist/bundle-report.html",
						gzipSize: true,
						brotliSize: true,
					}),
				]
			: []),
		serviceWorker(),
	],
	base: "./",
	test: {
		environment: "jsdom",
		globals: true,
	},
});

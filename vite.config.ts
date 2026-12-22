import { visualizer } from "rollup-plugin-visualizer";
import { defineConfig } from "vitest/config";
import { resolveAppVersion } from "./appVersion.ts";
import { serviceWorker } from "./pwa.ts";

// https://vite.dev/config/
export default defineConfig({
	define: {
		__APP_VERSION__: JSON.stringify(resolveAppVersion()),
	},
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

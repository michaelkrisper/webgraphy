import { defineConfig } from "vitest/config";
import { resolveAppVersion } from "./appVersion.ts";

export default defineConfig(({ mode }) => ({
	define: {
		__APP_VERSION__: JSON.stringify(resolveAppVersion()),
	},
	test: {
		globals: true,
		// Tests that need a DOM say so: `// @vitest-environment jsdom`. The
		// interface itself is tested in a real browser (e2e/).
		environment: "node",
		setupFiles: ["src/__tests__/setup.ts"],
		// e2e/ holds Playwright specs. They match Vitest's default *.spec
		// pattern but must only ever run under `npx playwright test`.
		exclude: ["**/node_modules/**", "dist/**", "e2e/**", ".claude/**"],
		benchmark: {
			include: ["src/**/*.bench.ts"],
			// The warning works by wrapping every module export getter in a
			// counting closure (Map lookup + string key per access), which made
			// the hot-path benchmarks 2-5x slower against the control and would
			// fail the baseline gate on measurement overhead alone.
			suppressExportGetterWarnings: true,
		},
		// Benchmark files must not run concurrently: parallel workers compete
		// for CPU and memory bandwidth, so each file measures the others'
		// contention rather than its own code. Plain tests stay parallel.
		fileParallelism: mode !== "benchmark",
		coverage: {
			provider: "v8",
			reporter: ["text", "json", "html"],
			// The interface (src/ui) runs in a real browser only, see e2e/.
			exclude: ["node_modules", "dist", "e2e", "src/ui", "src/main.js"],
			// Kept just under the current actuals so coverage can only go up.
			// Ratchet these when they rise; never lower them.
			thresholds: {
				statements: 95,
				branches: 87,
				functions: 93,
				lines: 96,
			},
		},
	},
}));

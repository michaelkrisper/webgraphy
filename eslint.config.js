import js from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import globals from "globals";
import tseslint from "typescript-eslint";

export default defineConfig([
	globalIgnores(["dist", "coverage", ".remember", ".claude"]),
	{
		files: ["**/*.{ts,js}"],
		extends: [js.configs.recommended, tseslint.configs.recommended],
		languageOptions: {
			ecmaVersion: 2020,
			globals: { ...globals.browser, __APP_VERSION__: "readonly" },
		},
	},
]);

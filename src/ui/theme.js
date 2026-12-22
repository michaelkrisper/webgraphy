// The colour theme: the user's choice, or else the system's light/dark
// preference. Everything drawn by CSS reads it from custom properties.

import { loadFontSet } from "../fonts.js";
import { createStore } from "../store/createStore.js";
import {
	THEME_COLOR_SCHEME,
	THEME_CYCLE,
	THEMES,
	themeChromeColor,
} from "../themes.js";

/** @import { FontSet } from "../fonts.js" */
/** @import { Theme, ThemeName } from "../themes.js" */

const STORAGE_KEY = "theme";

/** @type {Record<ThemeName, FontSet>} */
const FONTS = {
	light: "plex",
	dark: "plex",
	matrix: "jetbrains",
	winnie: "serif",
	unicorn: "comic",
};

/** @type {Record<string, keyof Theme>} */
const VARIABLES = {
	"--font-family": "fontFamily",
	"--font-family-mono": "fontFamilyMono",
	"--text-color": "text",
	"--text-muted-color": "textMuted",
	"--text-mid": "textMid",
	"--text-light": "textLight",
	"--plot-bg": "plotBg",
	"--sidebar-bg": "bg2",
	"--bg": "bg",
	"--bg2": "bg2",
	"--bg3": "bg3",
	"--border-color": "border",
	"--border2": "border2",
	"--accent": "accent",
	"--danger": "danger",
	"--success": "success",
	"--shadow": "shadow",
	"--select-bg": "selectBg",
	"--select-color": "selectColor",
	"--btn-border": "btnBorder",
	"--btn-color": "btnColor",
	"--card-border": "cardBorder",
	"--section-header-bg": "sectionHeaderBg",
	"--axis-color": "axisColor",
	"--grid-color": "gridColor",
	"--label-color": "labelColor",
	"--tooltip-bg": "tooltipBg",
	"--tooltip-color": "tooltipColor",
	"--tooltip-border": "tooltipBorder",
	"--tooltip-divider-color": "tooltipDividerColor",
	"--tooltip-sub-color": "tooltipSubColor",
	"--snap-line-color": "snapLineColor",
	"--no-data-color": "noDataColor",
};

const prefersDark = matchMedia("(prefers-color-scheme: dark)");

const chosenTheme = () =>
	THEME_CYCLE.find((name) => name === localStorage.getItem(STORAGE_KEY));

/** @returns {ThemeName} */
const effectiveTheme = () =>
	chosenTheme() ?? (prefersDark.matches ? "dark" : "light");

export const themeStore = createStore(() => ({ name: effectiveTheme() }));

/** The colours and fonts of the theme on screen. */
export const currentTheme = () => THEMES[themeStore.getState().name];

/** @param {ThemeName} name */
export function chooseTheme(name) {
	localStorage.setItem(STORAGE_KEY, name);
	apply();
}

/**
 * Loads a theme's fonts without applying it, for drawing in another theme than
 * the one shown. Resolves once their faces are registered.
 * @param {ThemeName} name
 */
export const loadThemeFonts = (name) => loadFontSet(FONTS[name]);

/**
 * Every `<meta>` of that name: index.html has one theme-color per colour
 * scheme for the first paint, and a theme wins whatever the system says.
 * @param {string} name
 * @param {string} content
 */
function setMeta(name, content) {
	for (const meta of document.querySelectorAll(`meta[name="${name}"]`))
		meta.setAttribute("content", content);
}

function apply() {
	const name = effectiveTheme();
	const scheme = THEME_COLOR_SCHEME[name];
	const root = document.documentElement;
	void loadThemeFonts(name);
	root.dataset.theme = name;
	root.classList.toggle("dark", scheme === "dark");
	root.style.colorScheme = scheme;
	for (const [variable, key] of Object.entries(VARIABLES))
		root.style.setProperty(variable, `${THEMES[name][key]}`);
	setMeta("color-scheme", scheme);
	setMeta("theme-color", themeChromeColor(name));
	themeStore.setState({ name });
}

// The system's preference is followed until the user picks a theme, so it is
// never stored.
prefersDark.addEventListener("change", apply);
apply();

// The column on the right: toolbar, data sources, series and footer, and the
// two buttons left over when it is folded away.

import {
	Cat,
	Code,
	Columns3,
	Crosshair,
	FilePlus,
	HardDrive,
	Image,
	Keyboard,
	List,
	Moon,
	MoreHorizontal,
	PanelRightClose,
	Save,
	Scale,
	Sun,
	Table,
	Terminal,
	UnicornHead,
} from "../icons/iconData.js";
import { graphStore, withHistory } from "../store/graphStore.js";
import { THEME_CYCLE } from "../themes.js";
import { DEFAULT_X_AXIS_ID } from "../utils/axisCalculations.js";
import { SHORTCUTS, shortcutHint } from "../utils/shortcuts.js";
import { releaseVersion } from "../utils/version.js";
import { APP_VERSION } from "../version.js";
import { dataSources } from "./dataSources.js";
import {
	openDataTable,
	openHelp,
	openLicense,
	openShortcuts,
} from "./dialogs.js";
import { el } from "./dom.js";
import { exportItems, sessionItems } from "./exports.js";
import { icon, iconButton } from "./icon.js";
import { openFiles } from "./imports.js";
import { OPENS_POPOVER, toggleMenu } from "./popover.js";
import { seriesList } from "./seriesList.js";
import { sidebarResizer } from "./sidebarResizer.js";
import {
	storageReadout,
	storageShown,
	toggleStorageReadout,
} from "./storageReadout.js";
import { chooseTheme, themeStore } from "./theme.js";
import { view, watch } from "./view.js";

/** @import { IconData } from "../icons/iconData.js" */
/** @import { ThemeName } from "../themes.js" */

/** @type {Record<ThemeName, readonly [label: string, icon: IconData]>} */
const THEME_CHOICES = {
	light: ["Light", Sun],
	dark: ["Dark", Moon],
	matrix: ["Matrix", Terminal],
	winnie: ["Winnie", Cat],
	unicorn: ["Unicorn", UnicornHead],
};

// The legal pages are shared by all apps on krisperapps.de (German).
const LEGAL_PAGES = [
	["Imprint", "https://krisperapps.de/impressum", "Legal notice"],
	["Privacy", "https://krisperapps.de/datenschutz#webgraphy", "Privacy notice"],
	["Terms", "https://krisperapps.de/nutzung", "Terms of use"],
];
const SOURCE_CODE = "https://github.com/michaelkrisper/webgraphy";

const separator = () => el("span", { class: "sb-hdr-sep" });

/**
 * A toolbar button that turns something on the chart on and off.
 * @param {IconData} image
 * @param {string} what
 * @param {string} description
 * @param {boolean} on
 * @param {(on: boolean) => void} set
 */
const toggle = (image, what, description, on, set) =>
	iconButton(
		icon(image, 24),
		`${on ? "Hide" : "Show"} ${what}`,
		description,
		() => set(!on),
		{ class: on ? "sb-hdr-btn" : "sb-hdr-btn sb-hdr-btn--off" },
	);

/** Every X axis that is drawn has its own grid; without any, the button
 * drives X axis 1, where the next dataset lands. */
function verticalGridToggle() {
	const { xAxes, datasets, series, updateXAxis } = graphStore.getState();
	const plotted = new Set(series.map((s) => s.sourceId));
	const used = new Set(
		datasets
			.filter((d) => plotted.has(d.id))
			.map((d) => d.xAxisId || DEFAULT_X_AXIS_ID),
	);
	const drawn = xAxes.filter((a) => used.has(a.id));
	const axes = drawn.length > 0 ? drawn : xAxes.slice(0, 1);
	return toggle(
		Columns3,
		"Vertical Grid",
		"Grid lines at the X axis ticks, for every X axis in use",
		axes.every((a) => a.showGrid),
		(showGrid) =>
			withHistory(`${showGrid ? "show" : "hide"} vertical grid`, () => {
				for (const { id } of axes) updateXAxis(id, { showGrid });
			}),
	);
}

function themeButton() {
	const { name } = themeStore.getState();
	const [label, image] = THEME_CHOICES[name];
	return iconButton(
		icon(image, 24),
		`Theme: ${label} (click to change)`,
		"Opens the list of color themes",
		(event) =>
			toggleMenu(
				event,
				"Theme",
				THEME_CYCLE.map((theme) => ({
					icon: icon(THEME_CHOICES[theme][1], 16),
					label: THEME_CHOICES[theme][0],
					description: "Applies this color theme to the app and the chart",
					active: theme === name,
					run: () => chooseTheme(theme),
				})),
			),
		{ class: "sb-hdr-btn", "aria-label": `Theme: ${label}`, ...OPENS_POPOVER },
	);
}

const COLLAPSE_DESCRIPTION =
	"Hides the sidebar so the chart fills the window; the logo button brings it back";

const header = view(() => {
	const { crosshairVisible, legendVisible, ...actions } = graphStore.getState();
	return el(
		"header",
		{ class: "sb-header" },
		el(
			"button",
			{
				type: "button",
				class: "sb-logo-btn",
				"aria-label": "Collapse Sidebar",
				"aria-description": COLLAPSE_DESCRIPTION,
				onclick: () => collapse(true),
			},
			el("img", { src: "./favicon.svg", class: "sb-logo", alt: "" }),
		),
		iconButton(
			icon(FilePlus, 24),
			"Import Data Source",
			`Opens a CSV, JSON or Excel file, or a saved session (${shortcutHint(SHORTCUTS.openFile)}). You can also drop a file anywhere or paste spreadsheet cells (${shortcutHint(SHORTCUTS.pasteData)})`,
			openFiles,
			{ class: "sb-hdr-btn" },
		),
		el(
			"div",
			{ class: "sb-hdr-btns" },
			separator(),
			iconButton(
				icon(Save, 24),
				"Session & Export",
				"Opens a menu to open or save a session and to export the chart or the visible data",
				(event) =>
					toggleMenu(event, "Session & Export", [
						...sessionItems(),
						...exportItems(),
					]),
				{ class: "sb-hdr-btn", ...OPENS_POPOVER },
			),
			iconButton(
				icon(Table, 24),
				"View Data",
				"Shows the plotted values as a table to copy or export as CSV",
				openDataTable,
				{ class: "sb-hdr-btn" },
			),
			separator(),
			el("span", { class: "sb-spacer" }),
			verticalGridToggle(),
			toggle(
				Crosshair,
				"Crosshair",
				`Pointer lines with a tooltip of the nearest values; ${shortcutHint(SHORTCUTS.copyTooltip)} copies the tooltip`,
				crosshairVisible,
				actions.setCrosshairVisible,
			),
			toggle(
				List,
				"Legend",
				"List of series on the chart; its entries hide or show their series",
				legendVisible,
				actions.setLegendVisible,
			),
			themeButton(),
			separator(),
			iconButton(
				icon(PanelRightClose, 24),
				"Collapse Sidebar",
				COLLAPSE_DESCRIPTION,
				() => collapse(true),
				{ class: "sb-hdr-btn" },
			),
		),
	);
});
watch(
	graphStore,
	(s) => [
		s.crosshairVisible,
		s.legendVisible,
		s.datasets,
		s.series,
		s.xAxes.map((a) => a.showGrid).join(),
	],
	header.refresh,
);
watch(themeStore, (s) => [s.name], header.refresh);

/** Everything too rare for a place of its own.
 * @returns {import("./popover.js").MenuItem[]} */
const moreItems = () => [
	{
		icon: icon(Keyboard, 14),
		label: `Keyboard shortcuts (${shortcutHint(SHORTCUTS.showShortcuts)})`,
		description: "Lists every keyboard binding",
		run: openShortcuts,
	},
	{
		icon: icon(HardDrive, 14),
		label: storageShown() ? "Hide storage usage" : "Storage usage",
		description:
			"Browser storage used by your data and whether it is protected from eviction",
		run: toggleStorageReadout,
	},
	{
		icon: icon(Scale, 14),
		label: "License",
		description: "Shows the MIT license text",
		run: openLicense,
	},
	{
		icon: icon(Code, 14),
		label: "Source code",
		description: "Opens the GitHub repository in a new tab",
		run: () => window.open(SOURCE_CODE, "_blank", "noopener"),
	},
];

const footer = el(
	"footer",
	{ class: "sb-footer" },
	el(
		"div",
		{ class: "sb-footer-links" },
		el(
			"span",
			{ class: "sb-footer-version", title: `v${APP_VERSION}` },
			releaseVersion(APP_VERSION),
		),
		el("span", { class: "sb-footer-sep", "aria-hidden": true }, "|"),
		el(
			"button",
			{
				type: "button",
				class: "sb-footer-btn",
				"aria-description":
					"Explains the mouse and keyboard interactions, data import and export",
				onclick: openHelp,
			},
			"Help",
		),
		iconButton(
			icon(MoreHorizontal, 14),
			"Keyboard shortcuts, storage, license, source code",
			"Opens a menu with keyboard shortcuts, storage usage, license and source code",
			(event) => toggleMenu(event, "More", moreItems()),
			{ class: "sb-footer-btn", "aria-label": "More", ...OPENS_POPOVER },
		),
	),
	el("span", { class: "sb-footer-copy" }, "© Michael Krisper"),
	el(
		"nav",
		{ class: "sb-footer-legal", "aria-label": "Legal" },
		LEGAL_PAGES.map(([label, href, what]) =>
			el(
				"a",
				{
					href,
					target: "_blank",
					rel: "noopener",
					"aria-description": `${what} (German); opens in a new tab`,
				},
				label,
			),
		),
	),
	storageReadout,
);

export const sidebar = el("aside", { class: "sidebar" });
sidebar.append(
	sidebarResizer(sidebar),
	header.node,
	el("div", { class: "sb-body" }, dataSources, seriesList),
	footer,
);

/** What is left of the sidebar while it is folded away. */
export const collapsedMenu = el(
	"div",
	{ class: "collapsed-menu-btns", hidden: true },
	iconButton(
		el("img", { src: "./favicon.svg", alt: "" }),
		"Open Menu",
		"Shows the sidebar again, with data sources, series and settings",
		() => collapse(false),
		{ class: "collapsed-menu-btn" },
	),
	iconButton(
		icon(Image, 18),
		"Export Image or Data",
		"Opens a menu to export the chart as an image or the visible data as CSV",
		(event) => toggleMenu(event, "Export Image or Data", exportItems()),
		{ class: "collapsed-menu-btn", ...OPENS_POPOVER },
	),
);

/** @param {boolean} away */
function collapse(away) {
	sidebar.hidden = away;
	collapsedMenu.hidden = !away;
	// The button just pressed is gone; its counterpart takes the focus.
	const shown = away ? collapsedMenu : sidebar;
	shown.querySelector("button")?.focus();
}

// Icons from Lucide (https://lucide.dev), reduced to the ones the app uses.
// Their licence (ISC, partly MIT from Feather) is in ./LICENSE.

/**
 * @typedef {readonly [tag: "path" | "circle" | "rect" | "line" | "polyline" | "polygon" | "ellipse", attributes: Readonly<Record<string, string>>]} IconNode
 */

/**
 * Shapes on a 24 x 24 grid, by class name suffix.
 * @typedef {object} IconData
 * @property {string} name
 * @property {readonly IconNode[]} nodes
 */

/** @type {IconData} */
export const AlertCircle = {
	name: "circle-exclamation-point",
	nodes: [
		["circle", { cx: "12", cy: "12", r: "10" }],
		["line", { x1: "12", x2: "12", y1: "8", y2: "12" }],
		["line", { x1: "12", x2: "12.01", y1: "16", y2: "16" }],
	],
};
/** @type {IconData} */
export const ArrowUpDown = {
	name: "arrow-up-down",
	nodes: [
		["path", { d: "m21 16-4 4-4-4" }],
		["path", { d: "M17 20V4" }],
		["path", { d: "m3 8 4-4 4 4" }],
		["path", { d: "M7 4v16" }],
	],
};
/** @type {IconData} */
export const Calculator = {
	name: "calculator",
	nodes: [
		["rect", { width: "16", height: "20", x: "4", y: "2", rx: "2" }],
		["line", { x1: "8", x2: "16", y1: "6", y2: "6" }],
		["line", { x1: "16", x2: "16", y1: "14", y2: "18" }],
		["path", { d: "M16 10h.01" }],
		["path", { d: "M12 10h.01" }],
		["path", { d: "M8 10h.01" }],
		["path", { d: "M12 14h.01" }],
		["path", { d: "M8 14h.01" }],
		["path", { d: "M12 18h.01" }],
		["path", { d: "M8 18h.01" }],
	],
};
/** @type {IconData} */
export const Cat = {
	name: "cat",
	nodes: [
		[
			"path",
			{
				d: "M12 5c.67 0 1.35.09 2 .26 1.78-2 5.03-2.84 6.42-2.26 1.4.58-.42 7-.42 7 .57 1.07 1 2.24 1 3.44C21 17.9 16.97 21 12 21s-9-3-9-7.56c0-1.25.5-2.4 1-3.44 0 0-1.89-6.42-.5-7s4.72.23 6.5 2.23A9 9 0 0 1 12 5",
			},
		],
		["path", { d: "M8 14v.5" }],
		["path", { d: "M16 14v.5" }],
		["path", { d: "M11.25 16.25h1.5L12 17z" }],
	],
};
/** @type {IconData} */
export const ChartGantt = {
	name: "chart-gantt",
	nodes: [
		["path", { d: "M10 6h8" }],
		["path", { d: "M12 16h6" }],
		["path", { d: "M3 3v16a2 2 0 0 0 2 2h16" }],
		["path", { d: "M8 11h7" }],
	],
};
/** @type {IconData} */
export const Check = {
	name: "check",
	nodes: [["path", { d: "M20 6 9 17l-5-5" }]],
};
/** @type {IconData} */
export const ChevronDown = {
	name: "chevron-down",
	nodes: [["path", { d: "m6 9 6 6 6-6" }]],
};
/** @type {IconData} */
export const ChevronRight = {
	name: "chevron-right",
	nodes: [["path", { d: "m9 18 6-6-6-6" }]],
};
/** @type {IconData} */
export const ClipboardCopy = {
	name: "clipboard-copy",
	nodes: [
		["path", { d: "m15 11-3 3 3 3" }],
		["path", { d: "M16 4h2a2 2 0 0 1 2 2v4" }],
		["path", { d: "M20 14h-8" }],
		["path", { d: "M8 4H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" }],
		["rect", { x: "8", y: "2", width: "8", height: "4", rx: "1" }],
	],
};
/** @type {IconData} */
export const Clock = {
	name: "clock",
	nodes: [
		["circle", { cx: "12", cy: "12", r: "10" }],
		["path", { d: "M12 6v6l4 2" }],
	],
};
/** @type {IconData} */
export const Code = {
	name: "code",
	nodes: [
		["path", { d: "m16 18 6-6-6-6" }],
		["path", { d: "m8 6-6 6 6 6" }],
	],
};
/** @type {IconData} */
export const Columns3 = {
	name: "columns-3",
	nodes: [
		["rect", { width: "18", height: "18", x: "3", y: "3", rx: "2" }],
		["path", { d: "M9 3v18" }],
		["path", { d: "M15 3v18" }],
	],
};
/** @type {IconData} */
export const CornerLeftUp = {
	name: "corner-left-up",
	nodes: [
		["path", { d: "M14 9 9 4 4 9" }],
		["path", { d: "M20 20h-7a4 4 0 0 1-4-4V4" }],
	],
};
/** @type {IconData} */
export const Crosshair = {
	name: "crosshair",
	nodes: [
		["circle", { cx: "12", cy: "12", r: "10" }],
		["line", { x1: "22", x2: "18", y1: "12", y2: "12" }],
		["line", { x1: "6", x2: "2", y1: "12", y2: "12" }],
		["line", { x1: "12", x2: "12", y1: "6", y2: "2" }],
		["line", { x1: "12", x2: "12", y1: "22", y2: "18" }],
	],
};
/** @type {IconData} */
export const Download = {
	name: "download",
	nodes: [
		["path", { d: "M12 15V3" }],
		["path", { d: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" }],
		["path", { d: "m7 10 5 5 5-5" }],
	],
};
/** @type {IconData} */
export const Expand = {
	name: "expand",
	nodes: [
		["path", { d: "m15 15 6 6" }],
		["path", { d: "m15 9 6-6" }],
		["path", { d: "M21 16v5h-5" }],
		["path", { d: "M21 8V3h-5" }],
		["path", { d: "M3 16v5h5" }],
		["path", { d: "m3 21 6-6" }],
		["path", { d: "M3 8V3h5" }],
		["path", { d: "M9 9 3 3" }],
	],
};
/** @type {IconData} */
export const Eye = {
	name: "eye",
	nodes: [
		[
			"path",
			{
				d: "M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0",
			},
		],
		["circle", { cx: "12", cy: "12", r: "3" }],
	],
};
/** @type {IconData} */
export const EyeOff = {
	name: "eye-off",
	nodes: [
		[
			"path",
			{
				d: "M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.8 10.8 0 0 1-1.444 2.49",
			},
		],
		["path", { d: "M14.084 14.158a3 3 0 0 1-4.242-4.242" }],
		[
			"path",
			{
				d: "M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143",
			},
		],
		["path", { d: "m2 2 20 20" }],
	],
};
/** @type {IconData} */
export const FilePlus = {
	name: "file-plus",
	nodes: [
		[
			"path",
			{
				d: "M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z",
			},
		],
		["path", { d: "M14 2v5a1 1 0 0 0 1 1h5" }],
		["path", { d: "M9 15h6" }],
		["path", { d: "M12 18v-6" }],
	],
};
/** @type {IconData} */
export const FileSpreadsheet = {
	name: "file-spreadsheet",
	nodes: [
		[
			"path",
			{
				d: "M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z",
			},
		],
		["path", { d: "M14 2v5a1 1 0 0 0 1 1h5" }],
		["path", { d: "M8 13h2" }],
		["path", { d: "M14 13h2" }],
		["path", { d: "M8 17h2" }],
		["path", { d: "M14 17h2" }],
	],
};
/** @type {IconData} */
export const FlaskConical = {
	name: "flask-conical",
	nodes: [
		[
			"path",
			{
				d: "M14 2v6a2 2 0 0 0 .245.96l5.51 10.08A2 2 0 0 1 18 22H6a2 2 0 0 1-1.755-2.96l5.51-10.08A2 2 0 0 0 10 8V2",
			},
		],
		["path", { d: "M6.453 15h11.094" }],
		["path", { d: "M8.5 2h7" }],
	],
};
/** @type {IconData} */
export const FolderOpen = {
	name: "folder-open",
	nodes: [
		[
			"path",
			{
				d: "m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2",
			},
		],
	],
};
/** @type {IconData} */
export const Grid3x3 = {
	name: "grid-3x3",
	nodes: [
		["rect", { width: "18", height: "18", x: "3", y: "3", rx: "2" }],
		["path", { d: "M3 9h18" }],
		["path", { d: "M3 15h18" }],
		["path", { d: "M9 3v18" }],
		["path", { d: "M15 3v18" }],
	],
};
/** @type {IconData} */
export const GripVertical = {
	name: "grip-vertical",
	nodes: [
		["circle", { cx: "9", cy: "12", r: "1" }],
		["circle", { cx: "9", cy: "5", r: "1" }],
		["circle", { cx: "9", cy: "19", r: "1" }],
		["circle", { cx: "15", cy: "12", r: "1" }],
		["circle", { cx: "15", cy: "5", r: "1" }],
		["circle", { cx: "15", cy: "19", r: "1" }],
	],
};
/** @type {IconData} */
export const HardDrive = {
	name: "hard-drive",
	nodes: [
		["path", { d: "M10 16h.01" }],
		[
			"path",
			{
				d: "M2.212 11.577a2 2 0 0 0-.212.896V18a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-5.527a2 2 0 0 0-.212-.896L18.55 5.11A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z",
			},
		],
		["path", { d: "M21.946 12.013H2.054" }],
		["path", { d: "M6 16h.01" }],
	],
};
/** @type {IconData} */
export const Hash = {
	name: "hash",
	nodes: [
		["line", { x1: "4", x2: "20", y1: "9", y2: "9" }],
		["line", { x1: "4", x2: "20", y1: "15", y2: "15" }],
		["line", { x1: "10", x2: "8", y1: "3", y2: "21" }],
		["line", { x1: "16", x2: "14", y1: "3", y2: "21" }],
	],
};
/** @type {IconData} */
export const Image = {
	name: "image",
	nodes: [
		["rect", { width: "18", height: "18", x: "3", y: "3", rx: "2", ry: "2" }],
		["circle", { cx: "9", cy: "9", r: "2" }],
		["path", { d: "m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" }],
	],
};
/** @type {IconData} */
export const ImageDown = {
	name: "image-down",
	nodes: [
		[
			"path",
			{
				d: "M10.3 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10l-3.1-3.1a2 2 0 0 0-2.814.014L6 21",
			},
		],
		["path", { d: "m14 19 3 3v-5.5" }],
		["path", { d: "m17 22 3-3" }],
		["circle", { cx: "9", cy: "9", r: "2" }],
	],
};
/** @type {IconData} */
export const Keyboard = {
	name: "keyboard",
	nodes: [
		["path", { d: "M10 8h.01" }],
		["path", { d: "M12 12h.01" }],
		["path", { d: "M14 8h.01" }],
		["path", { d: "M16 12h.01" }],
		["path", { d: "M18 8h.01" }],
		["path", { d: "M6 8h.01" }],
		["path", { d: "M7 16h10" }],
		["path", { d: "M8 12h.01" }],
		["rect", { width: "20", height: "16", x: "2", y: "4", rx: "2" }],
	],
};
/** @type {IconData} */
export const List = {
	name: "list",
	nodes: [
		["path", { d: "M3 5h.01" }],
		["path", { d: "M3 12h.01" }],
		["path", { d: "M3 19h.01" }],
		["path", { d: "M8 5h13" }],
		["path", { d: "M8 12h13" }],
		["path", { d: "M8 19h13" }],
	],
};
/** @type {IconData} */
export const Moon = {
	name: "moon",
	nodes: [
		[
			"path",
			{
				d: "M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401",
			},
		],
	],
};
/** @type {IconData} */
export const MoreHorizontal = {
	name: "ellipsis",
	nodes: [
		["circle", { cx: "12", cy: "12", r: "1" }],
		["circle", { cx: "19", cy: "12", r: "1" }],
		["circle", { cx: "5", cy: "12", r: "1" }],
	],
};
/** @type {IconData} */
export const MoveHorizontal = {
	name: "move-horizontal",
	nodes: [
		["path", { d: "m18 8 4 4-4 4" }],
		["path", { d: "M2 12h20" }],
		["path", { d: "m6 8-4 4 4 4" }],
	],
};
/** @type {IconData} */
export const PanelRightClose = {
	name: "panel-right-close",
	nodes: [
		["rect", { width: "18", height: "18", x: "3", y: "3", rx: "2" }],
		["path", { d: "M15 3v18" }],
		["path", { d: "m8 9 3 3-3 3" }],
	],
};
/** @type {IconData} */
export const Pencil = {
	name: "pencil",
	nodes: [
		[
			"path",
			{
				d: "M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z",
			},
		],
		["path", { d: "m15 5 4 4" }],
	],
};
/** @type {IconData} */
export const Plus = {
	name: "plus",
	nodes: [
		["path", { d: "M5 12h14" }],
		["path", { d: "M12 5v14" }],
	],
};
/** @type {IconData} */
export const Rows3 = {
	name: "rows-3",
	nodes: [
		["rect", { width: "18", height: "18", x: "3", y: "3", rx: "2" }],
		["path", { d: "M21 9H3" }],
		["path", { d: "M21 15H3" }],
	],
};
/** @type {IconData} */
export const Save = {
	name: "save",
	nodes: [
		[
			"path",
			{
				d: "M15.2 3a2 2 0 0 1 1.4.6l3.8 3.8a2 2 0 0 1 .6 1.4V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z",
			},
		],
		["path", { d: "M17 21v-7a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1v7" }],
		["path", { d: "M7 3v4a1 1 0 0 0 1 1h7" }],
	],
};
/** @type {IconData} */
export const Scale = {
	name: "scale",
	nodes: [
		["path", { d: "M12 3v18" }],
		["path", { d: "m19 8 3 8a5 5 0 0 1-6 0zV7" }],
		["path", { d: "M3 7h1a17 17 0 0 0 8-2 17 17 0 0 0 8 2h1" }],
		["path", { d: "m5 8 3 8a5 5 0 0 1-6 0zV7" }],
		["path", { d: "M7 21h10" }],
	],
};
/** @type {IconData} */
export const Spline = {
	name: "spline",
	nodes: [
		["circle", { cx: "19", cy: "5", r: "2" }],
		["circle", { cx: "5", cy: "19", r: "2" }],
		["path", { d: "M5 17A12 12 0 0 1 17 5" }],
	],
};
/** @type {IconData} */
export const SquareFunction = {
	name: "square-function",
	nodes: [
		["rect", { width: "18", height: "18", x: "3", y: "3", rx: "2", ry: "2" }],
		["path", { d: "M9 17c2 0 2.8-1 2.8-2.8V10c0-2 1-3.3 3.2-3" }],
		["path", { d: "M9 11.2h5.7" }],
	],
};
/** @type {IconData} */
export const Sun = {
	name: "sun",
	nodes: [
		["circle", { cx: "12", cy: "12", r: "4" }],
		["path", { d: "M12 2v2" }],
		["path", { d: "M12 20v2" }],
		["path", { d: "m4.93 4.93 1.41 1.41" }],
		["path", { d: "m17.66 17.66 1.41 1.41" }],
		["path", { d: "M2 12h2" }],
		["path", { d: "M20 12h2" }],
		["path", { d: "m6.34 17.66-1.41 1.41" }],
		["path", { d: "m19.07 4.93-1.41 1.41" }],
	],
};
/** @type {IconData} */
export const Table = {
	name: "table",
	nodes: [
		["path", { d: "M12 3v18" }],
		["rect", { width: "18", height: "18", x: "3", y: "3", rx: "2" }],
		["path", { d: "M3 9h18" }],
		["path", { d: "M3 15h18" }],
	],
};
/** @type {IconData} */
export const Tag = {
	name: "tag",
	nodes: [
		[
			"path",
			{
				d: "M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z",
			},
		],
		["circle", { cx: "7.5", cy: "7.5", r: ".5", fill: "currentColor" }],
	],
};
/** @type {IconData} */
export const Terminal = {
	name: "terminal",
	nodes: [
		["path", { d: "M12 19h8" }],
		["path", { d: "m4 17 6-6-6-6" }],
	],
};
/** @type {IconData} */
export const Trash2 = {
	name: "trash",
	nodes: [
		["path", { d: "M10 11v6" }],
		["path", { d: "M14 11v6" }],
		["path", { d: "M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" }],
		["path", { d: "M3 6h18" }],
		["path", { d: "M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" }],
	],
};
/** @type {IconData} */
export const X = {
	name: "x",
	nodes: [
		["path", { d: "M18 6 6 18" }],
		["path", { d: "m6 6 12 12" }],
	],
};
/**
 * Not from Lucide.
 * @type {IconData}
 */
export const UnicornHead = {
	name: "unicorn-head",
	nodes: [
		["path", { d: "m15.6 4.8 2.7 2.3" }],
		["path", { d: "M15.5 10S19 7 22 2c-6 2-10 5-10 5" }],
		["path", { d: "M11.5 12H11" }],
		[
			"path",
			{
				d: "M5 15a4 4 0 0 0 4 4h7.8l.3.3a3 3 0 0 0 4-4.46L12 7c0-3-1-5-1-5S8 3 8 7c-4 1-6 3-6 3",
			},
		],
		["path", { d: "M2 4.5C4 3 6 3 6 3l2 4" }],
		["path", { d: "M6.14 17.8S4 19 2 22" }],
	],
};

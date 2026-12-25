import { generateDemoDataset, getDemoAppState } from "../services/demoData.js";
import { persistence } from "../services/persistence.js";
/**
 * @import {
 *   AppState,
 *   DataColumn,
 *   Dataset,
 *   ParsedDataset,
 *   SeriesConfig,
 *   XAxisConfig,
 *   YAxisConfig,
 * } from "../services/persistence.js"
 */
import { logSafeRange } from "../utils/axisScale.js";
/** @import { AxisScale } from "../utils/axisScale.js" */
import { getColumnIndex, timeColumnIndex } from "../utils/columns.js";
import { logger } from "../utils/logger.js";
import { pickSharedXAxisId } from "../utils/series.js";
import { createAutosave } from "./autosave.js";
import {
	axesWhereTheUserIs,
	fitXAxisTo,
	positiveRangeOn,
	releaseUnusedAxes,
	unusedAxes,
	withAllAxes,
	withRanges,
	xColumnOf,
} from "./axes.js";
import { calculateColumn } from "./calculateColumn.js";
import { createStore } from "./createStore.js";
import { createHistory } from "./history.js";
import { notify } from "./notificationStore.js";

/**
 * @typedef {object} GraphState
 * @property {Dataset[]} datasets
 * @property {SeriesConfig[]} series
 * @property {XAxisConfig[]} xAxes
 * @property {YAxisConfig[]} yAxes
 * @property {boolean} isLoaded
 * @property {string | null} highlightedSeriesId
 * @property {boolean} legendVisible
 * @property {(visible: boolean) => void} setLegendVisible
 * @property {boolean} crosshairVisible
 * @property {(visible: boolean) => void} setCrosshairVisible
 * @property {{ seriesId: string; color: string } | null} previewColor
 * @property {(preview: { seriesId: string; color: string } | null) => void} setPreviewColor
 * @property {{ seriesId: string; lineStyle?: SeriesConfig["lineStyle"]; pointStyle?: SeriesConfig["pointStyle"]; lineWidth?: number } | null} previewStyle
 * @property {(preview: { seriesId: string; lineStyle?: SeriesConfig["lineStyle"]; pointStyle?: SeriesConfig["pointStyle"]; lineWidth?: number } | null) => void} setPreviewStyle
 * @property {(dataset: ParsedDataset & { xAxisId?: string }) => void} addDataset Actions
 * @property {(datasetId: string, name: string, formula: string, replaceColumn?: string) => Promise<{ success: boolean; error?: string }>} addCalculatedColumn Computes a calculated column in the worker. With `replaceColumn` it edits
 *   that column instead: the old column stays until the new one is ready and
 *   the swap is a single undo step; a failure leaves state and history alone.
 * @property {(datasetId: string, columnName: string) => void} removeCalculatedColumn
 * @property {(id: string, updates: Partial<Dataset>) => void} updateDataset
 * @property {(datasetId: string, oldName: string, newName: string) => void} renameColumn
 * @property {(id: string) => void} removeDataset
 * @property {(series: SeriesConfig) => void} addSeries
 * @property {(id: string, updates: Partial<SeriesConfig>) => void} updateSeries
 * @property {(id: string, hidden: boolean) => void} updateSeriesVisibility
 * @property {(id: string) => void} removeSeries
 * @property {(id: string | null) => void} setHighlightedSeries
 * @property {(id: string, updates: Partial<XAxisConfig>) => void} updateXAxis
 * @property {(id: string, updates: Partial<YAxisConfig>) => void} updateYAxis
 * @property {(kind: "x" | "y", id: string, scale: AxisScale) => void} setAxisScale Switch an axis between linear and log. Going log with a range that
 *   reaches 0 or below refits it to the axis' positive data.
 * @property {(xUpdates: Record<string, { min: number; max: number }>, yUpdates: Record<string, { min: number; max: number }>) => void} batchUpdateAxes
 * @property {(fromId: string, toIndex: number) => void} reorderSeries
 * @property {() => void} undo
 * @property {() => void} redo
 * @property {(next: Workspace, label: string) => void} replaceWorkspace Swaps in a whole workspace (an opened session) as one undoable step.
 * @property {() => Promise<void>} loadPersistedState
 * @property {() => void} loadDemoData
 */

/**
 * What the user works on: undo brings it back, session files hold it, and the
 * browser keeps it.
 * @typedef {Pick<GraphState, "datasets" | "series" | "xAxes" | "yAxes" | "legendVisible" | "crosshairVisible">} Workspace
 */

/** @type {import("./createStore.js").Store<GraphState>} */
export const graphStore = createStore((set, get) => ({
	datasets: [],
	series: [],
	...unusedAxes(),
	isLoaded: false,
	highlightedSeriesId: null,
	setHighlightedSeries: (highlightedSeriesId) => set({ highlightedSeriesId }),
	previewColor: null,
	setPreviewColor: (previewColor) => set({ previewColor }),
	previewStyle: null,
	setPreviewStyle: (previewStyle) => set({ previewStyle }),
	legendVisible: true,
	setLegendVisible: (legendVisible) =>
		change(`${legendVisible ? "show" : "hide"} legend`, { legendVisible }),
	crosshairVisible: true,
	setCrosshairVisible: (crosshairVisible) =>
		change(`${crosshairVisible ? "show" : "hide"} crosshair`, {
			crosshairVisible,
		}),

	addDataset: (parsed) => {
		const { datasets, xAxes } = get();
		const { columns } = parsed;
		const xAxisColumn =
			parsed.xAxisColumn || columns[Math.max(0, timeColumnIndex(columns))];
		const column = xColumnOf({ ...parsed, xAxisColumn, xAxisId: "" });
		// An axis in use keeps its range: fitForNewSeries widens it once the new
		// data is plotted, unless the user zoomed in.
		const shared = parsed.xAxisId
			? undefined
			: pickSharedXAxisId(datasets, xAxes, column);
		const free = xAxes.find(({ id }) => !datasets.some((d) => d.xAxisId === id));
		const xAxisId = parsed.xAxisId || shared || (free ?? xAxes[0]).id;
		/** @type {Dataset} */
		const dataset = { ...parsed, xAxisColumn, xAxisId };
		change(`add dataset '${dataset.name}'`, {
			datasets: [...datasets, dataset],
			xAxes: shared ? xAxes : fitXAxisTo(xAxes, dataset),
		});
	},

	updateDataset: (id, updates) => {
		const dataset = datasetById(id);
		if (!dataset) return;
		const next = { ...dataset, ...updates };
		const moves =
			updates.xAxisId !== undefined || updates.xAxisColumn !== undefined;
		change(`edit dataset '${next.name}'`, {
			datasets: datasetsWith(next),
			...(moves && { xAxes: fitXAxisTo(get().xAxes, next) }),
		});
	},

	removeDataset: (id) => {
		const dataset = datasetById(id);
		if (!dataset) return;
		const state = get();
		change(
			`delete dataset '${dataset.name}'`,
			reduced({
				...state,
				datasets: state.datasets.filter((d) => d !== dataset),
				series: state.series.filter((s) => s.sourceId !== id),
			}),
		);
	},

	addCalculatedColumn: async (datasetId, name, formula, replaced) => {
		const target = name.trim();
		/** The dataset as it is now, if it can take the column. */
		const host = () => {
			const dataset = datasetById(datasetId);
			if (!dataset) throw new Error("Dataset not found");
			if (!target) throw new Error("Column name cannot be empty");
			if (target !== replaced && dataset.columns.includes(target))
				throw new Error(`Column "${target}" already exists`);
			return dataset;
		};
		try {
			const before = host();
			// A formula cannot use the column it is replacing.
			const { column, xColumn } = await calculateColumn(
				replaced === undefined ? before : withoutColumn(before, replaced),
				target,
				formula,
			);
			// Meanwhile the user may have gone on.
			const dataset = host();
			const { columns, data, xAxisColumn, xAxisId } = dataset;
			const editing = replaced !== undefined && columns.includes(replaced);
			withHistory(
				`${editing ? "edit" : "add"} calculated column '${target}'`,
				() => {
					if (xColumn) {
						if (editing) get().removeCalculatedColumn(datasetId, replaced);
						get().addDataset({
							id: `${datasetId}-sparse-${target}-${crypto.randomUUID()}`,
							name: target,
							columns: [xAxisColumn, target],
							data: [xColumn, column],
							rowCount: xColumn.data.length,
							xAxisColumn,
							xAxisId,
						});
					} else if (editing) {
						set(columnReplaced(dataset, replaced, target, column));
					} else {
						set({
							datasets: datasetsWith({
								...dataset,
								columns: [...columns, target],
								data: [...data, column],
							}),
						});
					}
				},
			);
			return { success: true };
		} catch (error) {
			return {
				success: false,
				error: error instanceof Error ? error.message : String(error),
			};
		}
	},

	removeCalculatedColumn: (datasetId, columnName) => {
		const dataset = datasetById(datasetId);
		if (!dataset || getColumnIndex(dataset, columnName) === -1) return;
		change(`delete column '${columnName}'`, {
			datasets: datasetsWith(withoutColumn(dataset, columnName)),
			series: get().series.filter(
				(s) => s.sourceId !== datasetId || s.yColumn !== columnName,
			),
		});
	},

	renameColumn: (datasetId, oldName, newName) => {
		const name = newName.trim();
		const dataset = datasetById(datasetId);
		if (!name || name === oldName || !dataset?.columns.includes(oldName)) return;
		if (dataset.columns.includes(name)) {
			notify({
				kind: "error",
				message: `Could not rename "${oldName}": a column named "${name}" already exists`,
			});
			return;
		}
		change(
			`rename column '${oldName}' to '${name}'`,
			columnReplaced(dataset, oldName, name),
		);
	},

	addSeries: (series) =>
		change(`add series '${seriesName(series)}'`, {
			series: [...get().series, series],
		}),

	updateSeries: (id, updates) => {
		const state = get();
		const current = state.series.find((s) => s.id === id);
		if (!current || !differs(current, updates)) return;
		const series = state.series.map((s) =>
			s === current ? { ...s, ...updates } : s,
		);
		const moves = (updates.yAxisId ?? current.yAxisId) !== current.yAxisId;
		change(
			seriesUpdateLabel(current, updates),
			moves ? reduced({ ...state, series }) : { series },
			`series:${id}:${Object.keys(updates).sort()}`,
		);
	},

	updateSeriesVisibility: (id, hidden) => {
		const { series } = get();
		const current = series.find((s) => s.id === id);
		if (!current) return;
		change(`${hidden ? "hide" : "show"} series '${seriesName(current)}'`, {
			series: series.map((s) => (s === current ? { ...s, hidden } : s)),
		});
	},

	reorderSeries: (id, index) => {
		const { series } = get();
		const moved = series.find((s) => s.id === id);
		if (!moved) return;
		change("reorder series", {
			series: series.filter((s) => s !== moved).toSpliced(index, 0, moved),
		});
	},

	removeSeries: (id) => {
		const state = get();
		const removed = state.series.find((s) => s.id === id);
		if (!removed) return;
		change(
			`delete series '${seriesName(removed)}'`,
			reduced({
				...state,
				series: state.series.filter((s) => s !== removed),
			}),
		);
	},

	updateXAxis: (id, updates) => {
		const { xAxes } = get();
		updateAxis("X", id, xAxes, updates, (axes) => ({ xAxes: axes }));
	},
	updateYAxis: (id, updates) => {
		const { yAxes } = get();
		updateAxis("Y", id, yAxes, updates, (axes) => ({ yAxes: axes }));
	},

	setAxisScale: (kind, id, scale) => {
		const state = get();
		/** @type {(XAxisConfig | YAxisConfig)[]} */
		const axes = kind === "x" ? state.xAxes : state.yAxes;
		const axis = axes.find((a) => a.id === id);
		if (!axis || (axis.scale ?? "linear") === scale) return;
		const updates = {
			scale,
			...(scale === "log" &&
				logSafeRange(axis.min, axis.max, positiveRangeOn(state, kind, id))),
		};
		if (kind === "x") state.updateXAxis(id, updates);
		else state.updateYAxis(id, updates);
	},

	batchUpdateAxes: (xRanges, yRanges) => {
		const state = get();
		const xAxes = withRanges(state.xAxes, xRanges);
		const yAxes = withRanges(state.yAxes, yRanges);
		if (xAxes !== state.xAxes || yAxes !== state.yAxes) set({ xAxes, yAxes });
	},

	undo: () => step("undo"),
	redo: () => step("redo"),

	replaceWorkspace: (next, label) =>
		withHistory(label, () => show(completed(next))),

	loadPersistedState: async () => {
		/** @type {AppState | null} */
		let saved;
		/** @type {Dataset[]} */
		let datasets;
		try {
			[saved, datasets] = await Promise.all([
				persistence.loadAppState(),
				persistence.getAllDatasets(),
			]);
		} catch (error) {
			// Storage switched off, private mode or a failed open. Whatever is on
			// disk stays as it is.
			logger.error("Failed to load saved data", { error });
			persistence.disable();
			notify({
				kind: "error",
				message:
					"Could not open browser storage — showing demo data. Changes in this session won't be saved.",
			});
			get().loadDemoData();
			return;
		}
		if (saved || datasets.length > 0) {
			set({ ...(saved && completed(saved)), datasets, isLoaded: true });
			autosave.markSaved(saved ? get() : { datasets });
		} else if (localStorage.getItem("webgraphy-cleared")) {
			localStorage.removeItem("webgraphy-cleared");
			set({ isLoaded: true });
		} else {
			get().loadDemoData();
		}
	},

	loadDemoData: () =>
		withHistory("load demo data", () => {
			const demo = generateDemoDataset();
			// It joins what is there, which may be demo data too.
			let { id } = demo;
			for (let n = 2; datasetById(id); n++) id = `${demo.id}-${n}`;
			const dataset = { ...demo, id };
			const { yAxes, series } = getDemoAppState(dataset);
			get().addDataset(dataset);
			set((state) => ({
				yAxes: state.yAxes.map((axis) => ({
					...axis,
					...yAxes.find((a) => a.id === axis.id),
				})),
				series: [...state.series, ...series],
				isLoaded: true,
			}));
		}),
}));

const autosave = createAutosave(graphStore);

/**
 * Writes what is not saved yet now, not a moment later: the page is about to
 * go away.
 */
export const flushPendingSaves = autosave.save;

// --- Undo and redo ----------------------------------------------------------

/** @type {ReturnType<typeof createHistory<Workspace>>} */
const graphHistory = createHistory();

/** Undo/redo stacks; subscribe for button state and labels. */
export const graphHistoryStore = graphHistory.store;

/**
 * @param {Workspace} state
 * @returns {Workspace}
 */
const workspaceOf = (state) => ({
	datasets: state.datasets,
	series: state.series,
	xAxes: state.xAxes,
	yAxes: state.yAxes,
	legendVisible: state.legendVisible,
	crosshairVisible: state.crosshairVisible,
});

let recording = false;

/**
 * Makes everything `fn` changes one undoable step, also what further actions
 * it calls do. No step without a change, and none before the workspace is
 * loaded. Steps with the same `coalesceKey` in quick succession (dragging a
 * colour, typing) become one.
 * @template T
 * @param {string} label
 * @param {() => T} fn
 * @param {string} [coalesceKey]
 * @returns {T}
 */
export function withHistory(label, fn, coalesceKey) {
	const state = graphStore.getState();
	if (recording || !state.isLoaded) return fn();
	const before = workspaceOf(state);
	recording = true;
	try {
		return fn();
	} finally {
		recording = false;
		if (differs(graphStore.getState(), before))
			graphHistory.push(label, before, coalesceKey);
	}
}

/**
 * The one way an action changes the workspace: as a step to undo.
 * @param {string} label
 * @param {Partial<Workspace>} next
 * @param {string} [coalesceKey]
 */
const change = (label, next, coalesceKey) =>
	withHistory(label, () => graphStore.setState(next), coalesceKey);

/**
 * Puts another workspace on screen. What was being tried on the old one ends.
 * @param {Workspace} workspace
 */
const show = (workspace) =>
	graphStore.setState({
		...workspaceOf(workspace),
		highlightedSeriesId: null,
		previewColor: null,
		previewStyle: null,
	});

/** @param {"undo" | "redo"} direction */
function step(direction) {
	const state = graphStore.getState();
	if (!state.isLoaded) return;
	const snapshot = graphHistory[direction](workspaceOf(state))?.snapshot;
	if (snapshot) show({ ...snapshot, ...axesWhereTheUserIs(state, snapshot) });
}

/**
 * Id of the newest undoable entry, e.g. to bind a toast's Undo button to it.
 * @returns {number | undefined}
 */
export function latestHistoryId() {
	return graphHistoryStore.getState().past.at(-1)?.id;
}

/**
 * Undoes entry `id` only while it is still the newest one, so a stale toast
 * cannot undo some later, unrelated action. Returns whether it undid.
 * @param {number} id
 * @returns {boolean}
 */
export function undoIfLatest(id) {
	if (latestHistoryId() !== id) return false;
	graphStore.getState().undo();
	return true;
}

// --- What the actions share -------------------------------------------------

/** @param {string} id */
const datasetById = (id) =>
	graphStore.getState().datasets.find((d) => d.id === id);

/**
 * The datasets with `next` in the place of the one with its id.
 * @param {Dataset} next
 */
const datasetsWith = (next) =>
	graphStore.getState().datasets.map((d) => (d.id === next.id ? next : d));

/**
 * @param {Dataset} dataset
 * @param {string} column
 * @returns {Dataset}
 */
function withoutColumn(dataset, column) {
	const index = getColumnIndex(dataset, column);
	return {
		...dataset,
		columns: dataset.columns.filter((_, i) => i !== index),
		data: dataset.data.filter((_, i) => i !== index),
	};
}

/**
 * Gives a column another name, and other data if there is any. The x axis and
 * the series that show it follow, with the name of a series that was called
 * like it.
 * @param {Dataset} dataset
 * @param {string} oldName
 * @param {string} newName
 * @param {DataColumn} [data]
 */
function columnReplaced(dataset, oldName, newName, data) {
	const index = dataset.columns.indexOf(oldName);
	/** @param {string} name */
	const renamed = (name) => (name === oldName ? newName : name);
	return {
		datasets: datasetsWith({
			...dataset,
			columns: dataset.columns.map(renamed),
			data: data ? dataset.data.with(index, data) : dataset.data,
			xAxisColumn: renamed(dataset.xAxisColumn),
		}),
		series: graphStore
			.getState()
			.series.map((s) =>
				s.sourceId === dataset.id && s.yColumn === oldName
					? { ...s, yColumn: newName, name: renamed(s.name) }
					: s,
			),
	};
}

/**
 * The workspace after something was taken off its axes.
 * @param {Workspace} workspace
 * @returns {Partial<Workspace>}
 */
const reduced = ({ datasets, series, ...rest }) => ({
	datasets,
	series,
	...(datasets.length === 0 && series.length === 0
		? unusedAxes()
		: releaseUnusedAxes({ datasets, series, ...rest })),
});

/**
 * A saved workspace with what an older version did not save.
 * @template {AppState} T
 * @param {T} saved
 * @returns {T}
 */
const completed = (saved) => ({
	...saved,
	series: saved.series.map((s) => ({ ...s, hidden: s.hidden ?? false })),
	...withAllAxes(saved),
});

/**
 * @template {XAxisConfig | YAxisConfig} A
 * @param {"X" | "Y"} kind
 * @param {string} id
 * @param {A[]} axes
 * @param {Partial<A>} updates
 * @param {(axes: A[]) => Partial<Workspace>} partial
 */
function updateAxis(kind, id, axes, updates, partial) {
	const current = axes.find((a) => a.id === id);
	if (!current) return;
	const next = partial(
		axes.map((a) => (a === current ? { ...a, ...updates } : a)),
	);
	// The range alone is only where the user looks, nothing to undo.
	const { min, max } = current;
	if (!differs(current, { ...updates, min, max })) graphStore.setState(next);
	else
		change(
			axisUpdateLabel(kind, id, updates),
			next,
			`${kind}:${id}:${Object.keys(updates).sort()}`,
		);
}

/** @param {SeriesConfig} s */
const seriesName = (s) => s.name || s.yColumn;

/**
 * @template {object} T
 * @param {T} current
 * @param {Partial<T>} updates
 */
const differs = (current, updates) =>
	/** @type {(keyof T)[]} */ (Object.keys(updates)).some(
		(k) => current[k] !== updates[k],
	);

/**
 * @param {SeriesConfig} s
 * @param {Partial<SeriesConfig>} updates
 * @returns {string}
 */
function seriesUpdateLabel(s, updates) {
	const name = seriesName(s);
	if ("lineColor" in updates || "pointColor" in updates)
		return `change color of '${name}'`;
	if ("lineStyle" in updates) return `change line style of '${name}'`;
	if ("lineWidth" in updates) return `change line width of '${name}'`;
	if ("pointStyle" in updates) return `change point style of '${name}'`;
	if ("yAxisId" in updates)
		return `move '${name}' to Y axis ${updates.yAxisId?.split("-")[1]}`;
	if ("yColumn" in updates || "sourceId" in updates)
		return `change column of '${name}'`;
	if ("name" in updates) return `rename series '${name}'`;
	return `edit series '${name}'`;
}

/**
 * @param {"X" | "Y"} kind
 * @param {string} id
 * @param {Partial<XAxisConfig & YAxisConfig>} updates
 * @returns {string}
 */
function axisUpdateLabel(kind, id, updates) {
	const axis = `${kind} axis ${id.split("-")[1]}`;
	if ("name" in updates || "title" in updates) return `rename ${axis}`;
	if ("showGrid" in updates)
		return `${updates.showGrid ? "show" : "hide"} ${axis} grid`;
	if ("position" in updates) return `move ${axis} to the ${updates.position}`;
	if ("scale" in updates)
		return `set ${axis} to ${updates.scale === "log" ? "log" : "linear"} scale`;
	return `edit ${axis}`;
}

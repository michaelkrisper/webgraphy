import { createStore } from "./createStore.js";
import {
	DEMO_DATASET_ID,
	generateDemoDataset,
	getDemoAppState,
} from "../services/demoData.js";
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
import { AXIS_EPSILON, DEFAULT_X_AXIS_ID } from "../utils/axisCalculations.js";
import { logSafeRange, positiveBounds } from "../utils/axisScale.js";
/** @import { AxisScale } from "../utils/axisScale.js" */
import { getColumnIndex, xModeFor } from "../utils/columns.js";
import { pickSharedXAxisId } from "../utils/series.js";
import { logger } from "../utils/logger.js";
import { evaluateFormulaInWorker } from "../workers/formulaClient.js";
import { notify } from "./notificationStore.js";
import { createHistory } from "./history.js";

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
 * @property {(next: GraphSnapshot, label: string) => void} replaceWorkspace Swaps in a whole workspace (an opened session) as one undoable step.
 * @property {() => Promise<void>} loadPersistedState
 * @property {() => Promise<void>} loadDemoData
 */

/** @returns {XAxisConfig[]} */
const createInitialXAxes = () => {
	return Array.from({ length: 9 }, (_, i) => ({
		id: `axis-${i + 1}`,
		name: "",
		min: 0,
		max: 100,
		showGrid: i === 0,
		xMode: "numeric",
		scale: "linear",
	}));
};

/** @returns {YAxisConfig[]} */
const createInitialYAxes = () => {
	return Array.from({ length: 9 }, (_, i) => ({
		id: `axis-${i + 1}`,
		name: `Axis ${i + 1}`,
		min: 0,
		max: 100,
		position: i % 2 === 0 ? "left" : "right",
		color: "#475569",
		showGrid: i === 0,
		scale: "linear",
	}));
};

/**
 * Column bounds are {Infinity, -Infinity} for a 0-row or all-NaN column. Such
 * a range must never reach an axis: it renders nothing and fails the
 * viewport schema on reload.
 * @param {{ min: number; max: number }} [r]
 * @returns {r is { min: number; max: number }}
 */
const isFiniteRange = (r) =>
	!!r && Number.isFinite(r.min) && Number.isFinite(r.max) && r.min <= r.max;

/**
 * @param {DataColumn} [col]
 * @returns {{ min: number; max: number }}
 */
const axisRangeFor = (col) =>
	col && isFiniteRange(col.bounds) ? col.bounds : { min: 0, max: 100 };

/**
 * Persistence drops invalid axis entries; every fixed slot must still exist.
 * @template {{ id: string }} T
 * @param {T[]} saved
 * @param {T[]} defaults
 */
const withAllSlots = (saved, defaults) => [
	...saved,
	...defaults.filter((d) => !saved.some((a) => a.id === d.id)),
];

/**
 * The x axis refitted to a newly bound column. A log axis keeps log only for
 * numeric data (dates and categories fall back to linear) and is fitted to
 * the column's positive values.
 * @param {XAxisConfig} a
 * @param {DataColumn} [col]
 * @returns {XAxisConfig}
 */
const fitXAxisToColumn = (a, col) => {
	const bounds = axisRangeFor(col);
	const xMode = xModeFor(col);
	if (a.scale !== "log") return { ...a, ...bounds, xMode };
	if (xMode !== "numeric") return { ...a, ...bounds, xMode, scale: "linear" };
	const positive = col ? positiveBounds(col.data, col.refPoint) : null;
	return { ...a, ...logSafeRange(bounds.min, bounds.max, positive), xMode };
};

/**
 * Positive-value bounds over every column plotted on an axis.
 * @param {Pick<GraphState, "datasets" | "series">} state
 * @param {"x" | "y"} kind
 * @param {string} id
 * @returns {{ min: number; max: number } | null}
 */
function positiveAxisBounds(state, kind, id) {
	/** @type {DataColumn[]} */
	const cols = [];
	if (kind === "x") {
		for (const d of state.datasets) {
			if ((d.xAxisId || DEFAULT_X_AXIS_ID) !== id) continue;
			const col = d.data[getColumnIndex(d, d.xAxisColumn)];
			if (col) cols.push(col);
		}
	} else {
		for (const s of state.series) {
			if (s.yAxisId !== id) continue;
			const d = state.datasets.find((ds) => ds.id === s.sourceId);
			const col = d?.data[getColumnIndex(d, s.yColumn)];
			if (col) cols.push(col);
		}
	}
	let min = Infinity;
	let max = -Infinity;
	for (const col of cols) {
		const b = positiveBounds(col.data, col.refPoint);
		if (!b) continue;
		if (b.min < min) min = b.min;
		if (b.max > max) max = b.max;
	}
	return min === Infinity ? null : { min, max };
}

/** @type {Promise<void> | null} */
let persistedLoad = null;

const createEmptyState = () => ({
	datasets: [],
	series: [],
	xAxes: createInitialXAxes(),
	yAxes: createInitialYAxes(),
});

/** @type {import("./createStore.js").Store<GraphState>} */
export const graphStore = createStore((set, get) => ({
	datasets: [],
	series: [],
	xAxes: createInitialXAxes(),
	yAxes: createInitialYAxes(),
	isLoaded: false,
	highlightedSeriesId: null,
	legendVisible: true,
	setLegendVisible: (visible) => {
		const before = beginHistory();
		set({ legendVisible: visible });
		commitHistory(before, visible ? "show legend" : "hide legend");
		if (graphStore.getState().isLoaded) debouncedSaveConfig();
	},
	crosshairVisible: true,
	setCrosshairVisible: (visible) => {
		const before = beginHistory();
		set({ crosshairVisible: visible });
		commitHistory(before, visible ? "show crosshair" : "hide crosshair");
		if (graphStore.getState().isLoaded) debouncedSaveConfig();
	},
	previewColor: null,
	setPreviewColor: (previewColor) => set({ previewColor }),
	previewStyle: null,
	setPreviewStyle: (previewStyle) => set({ previewStyle }),

	addCalculatedColumn: async (datasetId, name, formula, replaceColumn) => {
		const state = get();
		const stored = state.datasets.find((d) => d.id === datasetId);
		if (!stored) return { success: false, error: "Dataset not found" };
		const replaceIdx =
			replaceColumn === undefined ? -1 : stored.columns.indexOf(replaceColumn);
		// The edited column is out of scope for its own formula, exactly as if it
		// had been deleted first.
		const dataset =
			replaceIdx === -1
				? stored
				: {
						...stored,
						columns: stored.columns.filter((_, i) => i !== replaceIdx),
						data: stored.data.filter((_, i) => i !== replaceIdx),
					};

		const trimmedName = name.trim();
		if (!trimmedName)
			return { success: false, error: "Column name cannot be empty" };
		if (dataset.columns.includes(trimmedName)) {
			return {
				success: false,
				error: `Column "${trimmedName}" already exists`,
			};
		}

		// The parser is only needed here and in the (lazy) formula editor, so it
		// stays out of the entry chunk. Everything above validated the snapshot
		// taken at call time; the result is re-checked against live state below.
		const { compileFormula, matchRegressionFormula } = await import(
			"../utils/formula.js"
		);
		// Regressions get the [x, y] columns positionally instead of the
		// compiler's used-column list; the worker uses the same matcher.
		const regression = matchRegressionFormula(formula);
		if (regression && "error" in regression)
			return { success: false, error: regression.error };
		/** @type {{ data: Float32Array; refPoint: number }[]} */
		let columnData;

		if (regression) {
			const yColName = regression.column;
			const xColIdx = getColumnIndex(dataset, dataset.xAxisColumn);
			const yColIdx = getColumnIndex(dataset, yColName);
			if (xColIdx === -1 || yColIdx === -1)
				return { success: false, error: `Column not found: ${yColName}` };

			columnData = [
				{
					data: dataset.data[xColIdx].data,
					refPoint: dataset.data[xColIdx].refPoint,
				},
				{
					data: dataset.data[yColIdx].data,
					refPoint: dataset.data[yColIdx].refPoint,
				},
			];
		} else {
			const { usedColumnIndices, error } = compileFormula(
				formula,
				dataset.columns,
			);
			if (error) return { success: false, error };
			columnData = usedColumnIndices.map((idx) => ({
				data: dataset.data[idx].data,
				refPoint: dataset.data[idx].refPoint,
			}));
		}

		let result;
		try {
			result = await evaluateFormulaInWorker({
				datasetId,
				name: trimmedName,
				formula,
				columns: dataset.columns,
				rowCount: dataset.rowCount,
				columnData,
			});
		} catch (err) {
			return {
				success: false,
				error: err instanceof Error ? err.message : String(err),
			};
		}

		if (result.type === "success") {
			// The store may have changed during the worker round-trip: re-read
			// the dataset instead of writing back the stale snapshot, which would
			// resurrect a removed dataset or drop a concurrent edit.
			const current = get().datasets.find((d) => d.id === datasetId);
			if (!current)
				return { success: false, error: "Dataset was removed during calculation" };
			const { newColumn, sparseXColumn } = result;
			const replacing =
				replaceColumn !== undefined && current.columns.includes(replaceColumn);
			const label = replacing
				? `edit calculated column '${trimmedName}'`
				: `add calculated column '${trimmedName}'`;
			if (sparseXColumn && newColumn) {
				// Sparse result (avgDay/avgHour etc.) — create a compact sub-dataset
				const xColName = current.xAxisColumn;
				const sparseRowCount = sparseXColumn.data.length;
				/** @type {Dataset} */
				const sparseDataset = {
					id: `${datasetId}-sparse-${trimmedName}-${crypto.randomUUID()}`,
					name: trimmedName,
					columns: [xColName, trimmedName],
					data: [{ ...sparseXColumn }, { ...newColumn, formula }],
					rowCount: sparseRowCount,
					xAxisColumn: xColName,
					xAxisId: current.xAxisId,
				};
				// addDataset persists it.
				withHistory(label, () => {
					if (replacing) get().removeCalculatedColumn(datasetId, replaceColumn);
					get().addDataset(sparseDataset);
				});
			} else if (newColumn) {
				/** @type {Dataset | undefined} */
				let updatedDataset;
				const before = beginHistory();
				set((state) => {
					const ds = state.datasets.find((d) => d.id === datasetId);
					if (!ds) return state;
					const idx = replacing ? ds.columns.indexOf(replaceColumn) : -1;
					if (ds.columns.some((c, i) => c === trimmedName && i !== idx))
						return state;
					const column = { ...newColumn, formula };
					/** @type {Dataset} */
					const next =
						idx === -1
							? {
									...ds,
									columns: [...ds.columns, trimmedName],
									data: [...ds.data, column],
								}
							: {
									...ds,
									columns: ds.columns.map((c, i) => (i === idx ? trimmedName : c)),
									data: ds.data.map((d, i) => (i === idx ? column : d)),
									xAxisColumn:
										ds.xAxisColumn === replaceColumn ? trimmedName : ds.xAxisColumn,
								};
					updatedDataset = next;
					// Series plotting the edited column follow it.
					const series =
						idx === -1 || replaceColumn === trimmedName
							? state.series
							: state.series.map((s) =>
									s.sourceId === datasetId && s.yColumn === replaceColumn
										? {
												...s,
												yColumn: trimmedName,
												name: s.name === replaceColumn ? trimmedName : s.name,
											}
										: s,
								);
					return {
						datasets: state.datasets.map((d) => (d.id === datasetId ? next : d)),
						series,
					};
				});
				commitHistory(before, label);
				if (!updatedDataset)
					return {
						success: false,
						error: `Column "${trimmedName}" already exists`,
					};
				persistence.saveDataset(updatedDataset);
			}
			if (get().isLoaded) debouncedSaveState();
			return { success: true };
		}

		return {
			success: false,
			error: result.error || "Calculation failed",
		};
	},

	removeCalculatedColumn: (datasetId, columnName) => {
		const before = beginHistory();
		set((state) => {
			const dataset = state.datasets.find((d) => d.id === datasetId);
			if (!dataset) return state;
			const colIdx = getColumnIndex(dataset, columnName);
			if (colIdx === -1) return state;
			const updatedDataset = {
				...dataset,
				columns: dataset.columns.filter((_, i) => i !== colIdx),
				data: dataset.data.filter((_, i) => i !== colIdx),
			};
			persistence.saveDataset(updatedDataset);
			const newSeries = state.series.filter(
				(s) => !(s.sourceId === datasetId && s.yColumn === columnName),
			);
			return {
				datasets: state.datasets.map((d) =>
					d.id === datasetId ? updatedDataset : d,
				),
				series: newSeries,
			};
		});
		commitHistory(before, `delete column '${columnName}'`);
		if (get().isLoaded) debouncedSaveState();
	},

	addDataset: (dataset) => {
		const state = get();

		const xAxisColumn =
			dataset.xAxisColumn ||
			dataset.columns.find(
				(c) => c.toLowerCase().includes("time") || c.toLowerCase().includes("date"),
			) ||
			dataset.columns[0];

		const col = dataset.data[getColumnIndex(dataset, xAxisColumn)];

		let xAxisId = dataset.xAxisId;
		// A shared axis keeps its range: fitForNewSeries widens it once the
		// new data is plotted, unless the user zoomed in.
		let shared = false;
		if (!xAxisId) {
			xAxisId = pickSharedXAxisId(state.datasets, state.xAxes, col);
			shared = !!xAxisId;
			xAxisId ||=
				state.xAxes.find((a) => !state.datasets.some((d) => d.xAxisId === a.id))
					?.id || state.xAxes[0].id;
		}

		/** @type {Dataset} */
		const newDataset = { ...dataset, xAxisColumn, xAxisId };

		const before = beginHistory();
		set((s) => ({
			datasets: [...s.datasets, newDataset],
			xAxes: shared
				? s.xAxes
				: s.xAxes.map((a) => (a.id === xAxisId ? fitXAxisToColumn(a, col) : a)),
		}));
		commitHistory(before, `add dataset '${newDataset.name}'`);

		persistence.saveDataset(newDataset);
		if (get().isLoaded) debouncedSaveState();
	},

	renameColumn: (datasetId, oldName, newName) => {
		const trimmed = newName.trim();
		if (!trimmed || trimmed === oldName) return;
		if (
			get()
				.datasets.find((d) => d.id === datasetId)
				?.columns.includes(trimmed)
		) {
			notify({
				kind: "error",
				message: `Could not rename "${oldName}": a column named "${trimmed}" already exists`,
			});
			return;
		}
		const before = beginHistory();
		set((state) => {
			const dataset = state.datasets.find((d) => d.id === datasetId);
			if (!dataset) return state;
			const updatedDataset = {
				...dataset,
				columns: dataset.columns.map((c) => (c === oldName ? trimmed : c)),
				xAxisColumn:
					dataset.xAxisColumn === oldName ? trimmed : dataset.xAxisColumn,
			};
			persistence.saveDataset(updatedDataset);
			const updatedSeries = state.series.map((s) =>
				s.sourceId === datasetId && s.yColumn === oldName
					? {
							...s,
							yColumn: trimmed,
							name: s.name === oldName ? trimmed : s.name,
						}
					: s,
			);
			return {
				datasets: state.datasets.map((d) =>
					d.id === datasetId ? updatedDataset : d,
				),
				series: updatedSeries,
			};
		});
		commitHistory(before, `rename column '${oldName}' to '${trimmed}'`);
		if (get().isLoaded) debouncedSaveState();
	},

	updateDataset: (id, updates) => {
		const before = beginHistory();
		set((state) => {
			const dataset = state.datasets.find((d) => d.id === id);
			if (!dataset) return state;

			const updatedDataset = { ...dataset, ...updates };
			const nextDatasets = state.datasets.map((d) =>
				d.id === id ? updatedDataset : d,
			);

			let nextXAxes = state.xAxes;
			if (updates.xAxisId !== undefined || updates.xAxisColumn !== undefined) {
				const xColIdx = getColumnIndex(updatedDataset, updatedDataset.xAxisColumn);
				const col = updatedDataset.data[xColIdx];
				if (col) {
					nextXAxes = state.xAxes.map((a) =>
						a.id === updatedDataset.xAxisId ? fitXAxisToColumn(a, col) : a,
					);
				}
			}

			persistence.saveDataset(updatedDataset);

			return {
				datasets: nextDatasets,
				xAxes: nextXAxes,
			};
		});
		const name = get().datasets.find((d) => d.id === id)?.name ?? id;
		commitHistory(before, `edit dataset '${name}'`);
		if (get().isLoaded) debouncedSaveState();
	},

	removeDataset: (id) => {
		const name = get().datasets.find((d) => d.id === id)?.name ?? id;
		const before = beginHistory();
		persistence.deleteDataset(id);
		set((state) => {
			const newDatasets = state.datasets.filter((d) => d.id !== id);
			const newSeries = state.series.filter((s) => s.sourceId !== id);
			if (newDatasets.length === 0 && newSeries.length === 0) {
				persistence.clearAppState();
				return createEmptyState();
			}
			return {
				datasets: newDatasets,
				series: newSeries,
				...releaseUnusedAxes(state, newSeries, newDatasets),
			};
		});
		commitHistory(before, `delete dataset '${name}'`);
		if (get().isLoaded) debouncedSaveState();
	},

	addSeries: (series) => {
		const before = beginHistory();
		set((state) => ({ series: [...state.series, series] }));
		commitHistory(before, `add series '${seriesName(series)}'`);
		if (get().isLoaded) debouncedSaveConfig();
	},

	updateSeries: (id, updates) => {
		const current = get().series.find((s) => s.id === id);
		if (!current || !differs(current, updates)) return;
		const before = beginHistory();
		const movesAxis =
			updates.yAxisId !== undefined && updates.yAxisId !== current.yAxisId;
		set((state) => {
			const series = state.series.map((s) =>
				s.id === id ? { ...s, ...updates } : s,
			);
			return movesAxis
				? { series, ...releaseUnusedAxes(state, series, state.datasets) }
				: { series };
		});
		commitHistory(
			before,
			seriesUpdateLabel(current, updates),
			`series:${id}:${Object.keys(updates).sort().join(",")}`,
		);
		if (get().isLoaded) {
			if (movesAxis) debouncedSaveState();
			else debouncedSaveConfig();
		}
	},

	updateSeriesVisibility: (id, hidden) => {
		const before = beginHistory();
		set((state) => ({
			series: state.series.map((s) => (s.id === id ? { ...s, hidden } : s)),
		}));
		const current = get().series.find((s) => s.id === id);
		const name = current ? seriesName(current) : id;
		commitHistory(before, `${hidden ? "hide" : "show"} series '${name}'`);
		if (get().isLoaded) debouncedSaveConfig();
	},

	removeSeries: (id) => {
		const removed = get().series.find((s) => s.id === id);
		const before = beginHistory();
		set((state) => {
			const index = state.series.findIndex((s) => s.id === id);
			const newSeries =
				index !== -1 ? state.series.toSpliced(index, 1) : state.series;
			if (newSeries.length === 0 && state.datasets.length === 0) {
				persistence.clearAppState();
				return createEmptyState();
			}
			return {
				series: newSeries,
				...releaseUnusedAxes(state, newSeries, state.datasets),
			};
		});
		commitHistory(
			before,
			`delete series '${removed ? seriesName(removed) : id}'`,
		);
		if (get().isLoaded) debouncedSaveState();
	},

	setHighlightedSeries: (id) => {
		set({ highlightedSeriesId: id });
	},

	updateXAxis: (id, updates) => {
		const current = get().xAxes.find((a) => a.id === id);
		const before =
			current && isConfigEdit(current, updates) ? beginHistory() : null;
		set((state) => ({
			xAxes: state.xAxes.map((a) => (a.id === id ? { ...a, ...updates } : a)),
		}));
		commitHistory(
			before,
			axisUpdateLabel("X", id, updates),
			`x:${id}:${Object.keys(updates).sort().join(",")}`,
		);
		if (get().isLoaded) debouncedSaveViewport();
	},

	updateYAxis: (id, updates) => {
		const current = get().yAxes.find((a) => a.id === id);
		const before =
			current && isConfigEdit(current, updates) ? beginHistory() : null;
		set((state) => ({
			yAxes: state.yAxes.map((a) => (a.id === id ? { ...a, ...updates } : a)),
		}));
		commitHistory(
			before,
			axisUpdateLabel("Y", id, updates),
			`y:${id}:${Object.keys(updates).sort().join(",")}`,
		);
		if (get().isLoaded) debouncedSaveViewport();
	},

	setAxisScale: (kind, id, scale) => {
		const state = get();
		const axis = (kind === "x" ? state.xAxes : state.yAxes).find(
			(a) => a.id === id,
		);
		if (!axis || (axis.scale ?? "linear") === scale) return;
		const updates =
			scale === "log"
				? {
						scale,
						...logSafeRange(axis.min, axis.max, positiveAxisBounds(state, kind, id)),
					}
				: { scale };
		if (kind === "x") get().updateXAxis(id, updates);
		else get().updateYAxis(id, updates);
	},

	batchUpdateAxes: (xUpdates, yUpdates) => {
		set((state) => {
			let changed = false;
			const nextX = state.xAxes.map((a) => {
				const upd = xUpdates[a.id];
				if (
					isFiniteRange(upd) &&
					(a.scale !== "log" || upd.min > 0) &&
					(Math.abs(upd.min - a.min) > AXIS_EPSILON ||
						Math.abs(upd.max - a.max) > AXIS_EPSILON)
				) {
					changed = true;
					return { ...a, ...upd };
				}
				return a;
			});
			const nextY = state.yAxes.map((a) => {
				const upd = yUpdates[a.id];
				if (
					isFiniteRange(upd) &&
					(a.scale !== "log" || upd.min > 0) &&
					(Math.abs(upd.min - a.min) > AXIS_EPSILON ||
						Math.abs(upd.max - a.max) > AXIS_EPSILON)
				) {
					changed = true;
					return { ...a, ...upd };
				}
				return a;
			});

			if (!changed) return state;
			return { xAxes: nextX, yAxes: nextY };
		});
		if (get().isLoaded) debouncedSaveViewport();
	},

	reorderSeries: (fromId, toIndex) => {
		const before = beginHistory();
		set((state) => {
			const fromIndex = state.series.findIndex((s) => s.id === fromId);
			if (fromIndex === -1) return state;
			const newSeries = [...state.series];
			const [item] = newSeries.splice(fromIndex, 1);
			newSeries.splice(toIndex, 0, item);
			return { series: newSeries };
		});
		commitHistory(before, "reorder series");
		if (get().isLoaded) debouncedSaveConfig();
	},

	undo: () => {
		const state = get();
		if (!state.isLoaded) return;
		const entry = graphHistory.undo(snapshotOf(state));
		if (entry) applySnapshot(entry.snapshot);
	},

	redo: () => {
		const state = get();
		if (!state.isLoaded) return;
		const entry = graphHistory.redo(snapshotOf(state));
		if (entry) applySnapshot(entry.snapshot);
	},

	replaceWorkspace: (next, label) => {
		const before = beginHistory();
		applySnapshot(
			{
				...next,
				series: next.series.map((s) => ({ ...s, hidden: s.hidden ?? false })),
				xAxes: withAllSlots(next.xAxes, createInitialXAxes()),
				yAxes: withAllSlots(next.yAxes, createInitialYAxes()),
			},
			false,
		);
		commitHistory(before, label);
	},

	loadPersistedState: () => {
		// StrictMode runs App's startup effect twice; both calls must share one
		// load, or an empty database gets the demo dataset added twice.
		persistedLoad ??= (async () => {
			/** @type {AppState | null} */
			let savedState;
			/** @type {Dataset[]} */
			let allDatasets;
			try {
				savedState = await persistence.loadAppState();
				// Builds before the `demo` flag saved the demo under its fixed id.
				allDatasets = (await persistence.getAllDatasets()).map((d) =>
					isLegacyDemoId(d.id) && !d.demo ? { ...d, demo: true } : d,
				);
			} catch (error) {
				// Storage disabled, private mode or a failed open: run on demo data
				// without persistence, which also keeps whatever is on disk intact.
				logger.error("Failed to load saved data", { error });
				persistence.disable();
				notify({
					kind: "error",
					message:
						"Could not open browser storage — showing demo data. Changes in this session won't be saved.",
				});
				try {
					await get().loadDemoData();
				} catch (demoError) {
					logger.error("Failed to load demo data", { error: demoError });
				} finally {
					if (!get().isLoaded) set({ isLoaded: true });
				}
				return;
			}

			if (savedState) {
				if (savedState.series) {
					savedState.series = savedState.series.map((s) => ({
						...s,
						hidden: s.hidden ?? false,
					}));
				}
				set({
					...savedState,
					xAxes: withAllSlots(savedState.xAxes, createInitialXAxes()),
					yAxes: withAllSlots(savedState.yAxes, createInitialYAxes()),
					datasets: allDatasets,
					isLoaded: true,
				});
				// Don't call debouncedSaveState immediately to avoid overwriting with incomplete data
			} else if (allDatasets.length > 0) {
				set({ datasets: allDatasets, isLoaded: true });
			} else if (localStorage.getItem("webgraphy-cleared")) {
				localStorage.removeItem("webgraphy-cleared");
				set({ isLoaded: true });
			} else {
				const { loadDemoData } = get();
				await loadDemoData();
			}
		})().finally(() => {
			persistedLoad = null;
		});
		return persistedLoad;
	},

	loadDemoData: async () => {
		// Demo data is appended alongside whatever is loaded, so a second load
		// needs its own dataset id.
		const ids = new Set(get().datasets.map((d) => d.id));
		const generated = generateDemoDataset();
		let id = generated.id;
		for (let n = 2; ids.has(id); n++) id = `${generated.id}-${n}`;
		const demoDataset = { ...generated, id };
		const demoState = getDemoAppState(demoDataset);

		withHistory("load demo data", () => {
			get().addDataset(demoDataset);

			set((state) => {
				const overrides = new Map(demoState.yAxes.map((c) => [c.id, c]));
				return {
					yAxes: state.yAxes.map((a) => {
						const o = overrides.get(a.id);
						return o ? { ...a, ...o } : a;
					}),
					series: [...state.series, ...demoState.series],
					isLoaded: true,
				};
			});
		});

		debouncedSaveState();
	},
}));

// --- Undo/redo -------------------------------------------------------------

/**
 * The user-meaningful slices undo/redo restores. Held by reference, never copied.
 * @typedef {Pick<GraphState, | "datasets" | "series" | "xAxes" | "yAxes" | "legendVisible" | "crosshairVisible">} GraphSnapshot
 */

/** @type {ReturnType<typeof createHistory<GraphSnapshot>>} */
const graphHistory = createHistory();

/** Undo/redo stacks; subscribe for button state and labels. */
export const graphHistoryStore = graphHistory.store;

/**
 * @param {GraphSnapshot} s
 * @returns {GraphSnapshot}
 */
const snapshotOf = (s) => ({
	datasets: s.datasets,
	series: s.series,
	xAxes: s.xAxes,
	yAxes: s.yAxes,
	legendVisible: s.legendVisible,
	crosshairVisible: s.crosshairVisible,
});

/**
 * @param {GraphSnapshot} a
 * @param {GraphSnapshot} b
 */
const sameSnapshot = (a, b) =>
	a.datasets === b.datasets &&
	a.series === b.series &&
	a.xAxes === b.xAxes &&
	a.yAxes === b.yAxes &&
	a.legendVisible === b.legendVisible &&
	a.crosshairVisible === b.crosshairVisible;

let historyDepth = 0;

/**
 * Starts recording one undoable step: returns the state to restore, or null
 * when nothing should be recorded (before the initial load, or inside a
 * {@link withHistory} group, which records the whole group instead).
 * @returns {GraphSnapshot | null}
 */
function beginHistory() {
	const state = graphStore.getState();
	return historyDepth > 0 || !state.isLoaded ? null : snapshotOf(state);
}

/**
 * Pushes the step begun by {@link beginHistory} unless the mutation left the
 * state untouched. Edits sharing a `coalesceKey` in quick succession (colour
 * drags, typing) merge into one entry.
 * @param {GraphSnapshot | null} before
 * @param {string} label
 * @param {string} [coalesceKey]
 * @returns {void}
 */
function commitHistory(before, label, coalesceKey) {
	if (before && !sameSnapshot(before, graphStore.getState())) {
		graphHistory.push(label, before, coalesceKey);
	}
}

/**
 * Runs a synchronous mutation as one undoable step; actions called inside
 * fold into it (an import adding datasets and series undoes as one step).
 * @template T
 * @param {string} label
 * @param {() => T} fn
 * @returns {T}
 */
export function withHistory(label, fn) {
	const before = beginHistory();
	historyDepth++;
	try {
		return fn();
	} finally {
		historyDepth--;
		commitHistory(before, label);
	}
}

/**
 * Id of the newest undoable entry, e.g. to bind a toast's Undo button to it.
 * @returns {number | undefined}
 */
export function latestHistoryId() {
	return graphHistory.store.getState().past.at(-1)?.id;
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

/** @returns {void} */
export function clearHistory() {
	graphHistory.clear();
}

/**
 * Demo data saved before the `demo` flag: its fixed id, or a numbered copy.
 * @param {string} id
 */
const isLegacyDemoId = (id) =>
	id === DEMO_DATASET_ID || id.startsWith(`${DEMO_DATASET_ID}-`);

/**
 * @param {Dataset[]} datasets
 * @param {string} axisId
 */
const xBinding = (datasets, axisId) =>
	datasets
		.filter((d) => (d.xAxisId || DEFAULT_X_AXIS_ID) === axisId)
		.map((d) => `${d.id}\u0000${d.xAxisColumn}`)
		.join("\n");

/**
 * @param {SeriesConfig[]} series
 * @param {string} axisId
 */
const yBinding = (series, axisId) =>
	series
		.filter((s) => s.yAxisId === axisId)
		.map((s) => `${s.sourceId}\u0000${s.yColumn}`)
		.sort()
		.join("\n");

/**
 * A slot nothing is plotted on any more drops what described its old data
 * (a custom Y title, the X title, a log scale), so the next data placed there
 * starts clean. Layout choices (side, grid) stay. Returns only what changed.
 * @param {Pick<GraphState, "xAxes" | "yAxes">} state
 * @param {readonly SeriesConfig[]} series
 * @param {readonly Dataset[]} datasets
 * @returns {Partial<Pick<GraphState, "xAxes" | "yAxes">>}
 */
function releaseUnusedAxes(state, series, datasets) {
	const usedY = new Set(series.map((s) => s.yAxisId));
	const usedX = new Set(datasets.map((d) => d.xAxisId || DEFAULT_X_AXIS_ID));
	let yChanged = false;
	const yAxes = state.yAxes.map((a) => {
		if (usedY.has(a.id) || (a.title === undefined && a.scale !== "log")) return a;
		yChanged = true;
		const next = { ...a, scale: /** @type {const} */ ("linear") };
		delete next.title;
		return next;
	});
	let xChanged = false;
	const xAxes = state.xAxes.map((a) => {
		if (usedX.has(a.id) || (!a.name && a.scale !== "log")) return a;
		xChanged = true;
		return { ...a, name: "", scale: /** @type {const} */ ("linear") };
	});
	return { ...(yChanged ? { yAxes } : {}), ...(xChanged ? { xAxes } : {}) };
}

/**
 * Undo is not a viewport history: an axis keeps its current range unless the
 * data plotted on it changes (e.g. a removed dataset comes back, or the x
 * column is switched back), in which case the snapshot's range is the one
 * that fits that data.
 * @param {GraphSnapshot} cur
 * @param {GraphSnapshot} target
 */
function mergeViewport(cur, target) {
	// A scale switch redefines what the range means, so it restores the
	// snapshot's range too (which is also the one valid for that scale).
	/**
	 * @template {{ id: string; min: number; max: number; scale?: AxisScale }} A
	 * @param {A} a
	 * @param {A | undefined} current
	 * @param {boolean} dataChanged
	 * @returns {A}
	 */
	const keep = (a, current, dataChanged) =>
		!current ||
		dataChanged ||
		(current.scale ?? "linear") !== (a.scale ?? "linear") ||
		(current.min === a.min && current.max === a.max)
			? a
			: { ...a, min: current.min, max: current.max };
	return {
		xAxes: target.xAxes.map((a) =>
			keep(
				a,
				cur.xAxes.find((c) => c.id === a.id),
				xBinding(cur.datasets, a.id) !== xBinding(target.datasets, a.id),
			),
		),
		yAxes: target.yAxes.map((a) =>
			keep(
				a,
				cur.yAxes.find((c) => c.id === a.id),
				yBinding(cur.series, a.id) !== yBinding(target.series, a.id),
			),
		),
	};
}

/**
 * `keepViewport`: undo/redo keeps the current ranges where the data allows it.
 * @param {GraphSnapshot} target
 */
function applySnapshot(target, keepViewport = true) {
	const cur = graphStore.getState();
	// IndexedDB already reflects `cur`: delete what disappears, re-save every
	// dataset whose object differs (restored, or an older column set).
	const targetIds = new Set(target.datasets.map((d) => d.id));
	for (const d of cur.datasets) {
		if (!targetIds.has(d.id)) persistence.deleteDataset(d.id);
	}
	const curById = new Map(cur.datasets.map((d) => [d.id, d]));
	for (const d of target.datasets) {
		if (curById.get(d.id) !== d) persistence.saveDataset(d);
	}
	graphStore.setState({
		datasets: target.datasets,
		series: target.series,
		...(keepViewport
			? mergeViewport(cur, target)
			: { xAxes: target.xAxes, yAxes: target.yAxes }),
		legendVisible: target.legendVisible,
		crosshairVisible: target.crosshairVisible,
		highlightedSeriesId: null,
		previewColor: null,
		previewStyle: null,
	});
	debouncedSaveState();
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
 * Range-only updates are viewport changes and stay out of the history.
 * @template {{ min: number; max: number }} A
 * @param {A} current
 * @param {Partial<A>} updates
 */
const isConfigEdit = (current, updates) =>
	/** @type {(keyof A)[]} */ (Object.keys(updates)).some(
		(k) => k !== "min" && k !== "max" && current[k] !== updates[k],
	);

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

/** @type {ReturnType<typeof setTimeout> | null} */
let viewportTimer = null;
/** @type {ReturnType<typeof setTimeout> | null} */
let configTimer = null;

// Schedule low-priority work via requestIdleCallback so persistence writes
// don't compete with a render burst. Falls back to setTimeout in non-Chromium
// browsers and during SSR/tests.
const requestIdle =
	typeof globalThis.requestIdleCallback === "function"
		? globalThis.requestIdleCallback
		: (/** @type {() => void} */ cb) => setTimeout(cb, 0);

function debouncedSaveViewport() {
	if (viewportTimer) clearTimeout(viewportTimer);
	viewportTimer = setTimeout(() => {
		viewportTimer = null;
		requestIdle(() => {
			const s = graphStore.getState();
			if (!s.isLoaded) return;
			persistence.saveViewport({ xAxes: s.xAxes, yAxes: s.yAxes });
		});
	}, 250);
}

function debouncedSaveConfig() {
	if (configTimer) clearTimeout(configTimer);
	configTimer = setTimeout(() => {
		configTimer = null;
		requestIdle(() => {
			const s = graphStore.getState();
			if (!s.isLoaded) return;
			persistence.saveConfig({
				series: s.series,
				legendVisible: s.legendVisible,
				crosshairVisible: s.crosshairVisible,
			});
		});
	}, 150);
}

function debouncedSaveState() {
	debouncedSaveViewport();
	debouncedSaveConfig();
}

/**
 * Writes viewport, config and pending datasets now instead of after their
 * debounce, for callers about to reload the page (e.g. an app update).
 * @returns {Promise<void>}
 */
export async function flushPendingSaves() {
	if (viewportTimer) clearTimeout(viewportTimer);
	if (configTimer) clearTimeout(configTimer);
	viewportTimer = null;
	configTimer = null;
	const s = graphStore.getState();
	await Promise.all([
		s.isLoaded &&
			persistence.saveAppState({
				xAxes: s.xAxes,
				yAxes: s.yAxes,
				series: s.series,
				legendVisible: s.legendVisible,
				crosshairVisible: s.crosshairVisible,
			}),
		persistence.flushAll(),
	]);
}

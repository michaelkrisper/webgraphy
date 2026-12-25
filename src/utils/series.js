/**
 * @import {
 *   DataColumn,
 *   Dataset,
 *   SeriesConfig,
 * } from "../services/persistence.js"
 */
import { COLOR_PALETTE } from "../themes.js";
import { DEFAULT_X_AXIS_ID } from "./axisId.js";
import { getColumnIndex, xModeFor } from "./columns.js";

/**
 * Line and point styles cycle alongside the colour so series identity does
 * not rest on hue alone: the palette is chosen to stay distinguishable under
 * colour-vision deficiency, but thin lines still lose most of a hue cue.
 *
 * The two periods are coprime, so the pair (line, point) enumerates all
 * twelve combinations before repeating: any two of the first twelve series
 * differ in shape whatever their colours do. Dense series drop the point
 * shape (see `isDenseSeries`) and keep only the dash as the shape cue.
 */
const LINE_STYLES = /** @type {const} */ (["solid", "dashed", "dotted"]);
const POINT_STYLES = /** @type {const} */ ([
	"circle",
	"square",
	"cross",
	"none",
]);

const Y_AXIS_SLOTS = 9;

/** Plot width assumed at creation time, before the real one is known. */
const NOMINAL_PLOT_WIDTH_PX = 1500;
/** Closer than this, neighbouring markers overlap into a solid rope. */
const MIN_PX_PER_MARKER = 3;

/**
 * @typedef {object} Range
 * @property {number} min
 * @property {number} max
 */

/**
 * @param {Range | undefined} r
 * @returns {r is Range}
 */
const isFiniteRange = (r) =>
	!!r && Number.isFinite(r.min) && Number.isFinite(r.max) && r.min <= r.max;

/**
 * Whether markers would pile up when the whole series is in view.
 * @param {number} pointCount
 * @returns {boolean}
 */
export const isDenseSeries = (pointCount) =>
	pointCount > NOMINAL_PLOT_WIDTH_PX / MIN_PX_PER_MARKER;

/**
 * @typedef {object} SeriesConfigOptions
 * @property {string} [yAxisId]
 * @property {number} [pointCount] Points in the series; dense series default to no markers.
 */

/**
 * @param {string} columnName
 * @param {string} sourceId
 * @param {number} existingSeriesCount
 * @param {boolean} [isCategorical]
 * @param {SeriesConfigOptions} [options]
 * @returns {SeriesConfig}
 */
export const buildSeriesConfig = (
	columnName,
	sourceId,
	existingSeriesCount,
	isCategorical = false,
	{ yAxisId = "axis-1", pointCount = 0 } = {},
) => {
	const color = COLOR_PALETTE[existingSeriesCount % COLOR_PALETTE.length];
	const lineStyle = LINE_STYLES[existingSeriesCount % LINE_STYLES.length];
	/** @type {SeriesConfig["pointStyle"]} */
	let pointStyle = POINT_STYLES[existingSeriesCount % POINT_STYLES.length];
	// A categorical series draws no line, so "none" points would leave it
	// invisible. Shift to the next shape rather than dropping the cue.
	if (isCategorical && pointStyle === "none") {
		pointStyle = POINT_STYLES[(existingSeriesCount + 1) % POINT_STYLES.length];
	} else if (!isCategorical && isDenseSeries(pointCount)) {
		pointStyle = "none";
	}
	return {
		id: crypto.randomUUID(),
		sourceId,
		name: columnName,
		yColumn: columnName,
		yAxisId,
		pointStyle,
		pointColor: color,
		lineStyle: isCategorical ? "none" : lineStyle,
		lineColor: color,
		hidden: false,
	};
};

/**
 * Overlap of two ranges as a share of their union (1 = identical).
 * @param {Range} a
 * @param {Range} b
 * @returns {number}
 */
const overlapRatio = (a, b) => {
	const union = Math.max(a.max, b.max) - Math.min(a.min, b.min);
	const inter = Math.min(a.max, b.max) - Math.max(a.min, b.min);
	if (inter < 0) return 0;
	return union > 0 ? inter / union : 1;
};

/**
 * Y-axis slot for a new series: the first slot no series uses yet. Once all
 * nine are taken, the axis whose current range overlaps `dataRange` most,
 * else the one carrying the fewest series.
 * @param {readonly Pick<SeriesConfig, "yAxisId">[]} existing
 * @param {readonly ({ id: string } & Range)[]} yAxes
 * @param {Range} [dataRange]
 * @returns {string}
 */
export function pickYAxisId(existing, yAxes, dataRange) {
	/** @type {Map<string, number>} */
	const counts = new Map();
	for (const s of existing) {
		counts.set(s.yAxisId, (counts.get(s.yAxisId) ?? 0) + 1);
	}
	const slots = Array.from({ length: Y_AXIS_SLOTS }, (_, i) => `axis-${i + 1}`);
	const free = slots.find((id) => !counts.has(id));
	if (free) return free;

	if (isFiniteRange(dataRange)) {
		/** @type {string | undefined} */
		let best;
		let bestScore = 0;
		for (const id of slots) {
			const axis = yAxes.find((a) => a.id === id);
			if (!isFiniteRange(axis)) continue;
			const score = overlapRatio(axis, dataRange);
			if (score > bestScore) {
				bestScore = score;
				best = id;
			}
		}
		if (best) return best;
	}

	let least = slots[0];
	for (const id of slots) {
		if ((counts.get(id) ?? 0) < (counts.get(least) ?? 0)) least = id;
	}
	return least;
}

/**
 * Columns imported together share a y axis when their ranges overlap and
 * their spans are within 10x of each other (a constant column joins any
 * range it falls inside) — e.g. min/mean/max of one sensor. Categorical
 * columns never share: each carries its own tick labels.
 */
const SHARED_AXIS_MAX_SPAN_RATIO = 10;

/**
 * @param {Range} a
 * @param {Range} b
 * @returns {boolean}
 */
const similarRanges = (a, b) => {
	if (a.min > b.max || b.min > a.max) return false;
	const sa = a.max - a.min;
	const sb = b.max - b.min;
	const lo = Math.min(sa, sb);
	return lo === 0 || Math.max(sa, sb) <= SHARED_AXIS_MAX_SPAN_RATIO * lo;
};

/**
 * Y axis for a single column plotted on its own (a column chip click): the
 * in-use axis whose series' data range is `similarRanges` to the column's,
 * as import groups them, else `pickYAxisId`. An axis carrying a categorical
 * series is never shared.
 * @param {readonly Dataset[]} datasets
 * @param {readonly SeriesConfig[]} existing
 * @param {readonly ({ id: string; scale?: "linear" | "log" } & Range)[]} yAxes
 * @param {{ bounds?: Range; categorical?: boolean }} column
 * @returns {string}
 */
export function pickYAxisIdForColumn(datasets, existing, yAxes, column) {
	const bounds = isFiniteRange(column.bounds) ? column.bounds : undefined;
	// A log axis would drop this column's values <= 0.
	const logAxes = new Set(
		bounds && bounds.min <= 0
			? yAxes.filter((a) => a.scale === "log").map((a) => a.id)
			: [],
	);
	if (bounds && !column.categorical) {
		// null: the axis carries a categorical series.
		/** @type {Map<string, Range | null>} */
		const ranges = new Map();
		for (const s of existing) {
			if (ranges.get(s.yAxisId) === null) continue;
			const ds = datasets.find((d) => d.id === s.sourceId);
			const col = ds?.data[getColumnIndex(ds, s.yColumn)];
			if (col?.categoryLabels) {
				ranges.set(s.yAxisId, null);
				continue;
			}
			if (!isFiniteRange(col?.bounds)) continue;
			const r = ranges.get(s.yAxisId);
			ranges.set(
				s.yAxisId,
				r
					? {
							min: Math.min(r.min, col.bounds.min),
							max: Math.max(r.max, col.bounds.max),
						}
					: { ...col.bounds },
			);
		}
		/** @type {string | undefined} */
		let best;
		let bestScore = -1;
		for (const [id, r] of ranges) {
			if (!r || logAxes.has(id) || !similarRanges(r, bounds)) continue;
			const score = overlapRatio(r, bounds);
			if (score > bestScore) {
				bestScore = score;
				best = id;
			}
		}
		if (best) return best;
	}
	return pickYAxisId(existing, yAxes, bounds);
}

/**
 * X axis a new dataset joins instead of taking a free slot: an in-use axis
 * whose datasets' x columns are the same kind as `col` (dates with dates,
 * numbers with numbers) and `similarRanges` to it, best overlap first.
 * Categorical columns never share, and a log axis is skipped for a column
 * with values <= 0. Undefined when no axis fits.
 * @param {readonly Dataset[]} datasets
 * @param {readonly { id: string; scale?: "linear" | "log" }[]} xAxes
 * @param {DataColumn | undefined} col
 * @returns {string | undefined}
 */
export function pickSharedXAxisId(datasets, xAxes, col) {
	const mode = xModeFor(col);
	const bounds = col?.bounds;
	if (mode === "categorical" || !isFiniteRange(bounds)) return undefined;
	// null: the axis carries a column of another kind.
	/** @type {Map<string, Range | null>} */
	const ranges = new Map();
	for (const d of datasets) {
		const id = d.xAxisId || DEFAULT_X_AXIS_ID;
		if (ranges.get(id) === null) continue;
		const c = d.data[getColumnIndex(d, d.xAxisColumn)];
		if (xModeFor(c) !== mode || !isFiniteRange(c?.bounds)) {
			ranges.set(id, null);
			continue;
		}
		const r = ranges.get(id);
		ranges.set(
			id,
			r
				? {
						min: Math.min(r.min, c.bounds.min),
						max: Math.max(r.max, c.bounds.max),
					}
				: { ...c.bounds },
		);
	}
	/** @type {string | undefined} */
	let best;
	let bestScore = -1;
	for (const [id, r] of ranges) {
		if (!r || !similarRanges(r, bounds)) continue;
		const axis = xAxes.find((a) => a.id === id);
		if (!axis || (axis.scale === "log" && bounds.min <= 0)) continue;
		const score = overlapRatio(r, bounds);
		if (score > bestScore) {
			bestScore = score;
			best = id;
		}
	}
	return best;
}

/**
 * The columns worth a look first: numbers before text and dates, and nothing
 * that is the same in every row unless there is nothing else.
 * @param {Pick<Dataset, "columns" | "data"> & { xAxisColumn?: string }} ds
 * @param {number} count at most
 * @returns {string[]}
 */
export function columnsToPlot({ columns, data, xAxisColumn }, count) {
	const all = columns.flatMap((name, i) =>
		name === xAxisColumn ? [] : [{ name, ...data[i] }],
	);
	const varying = all.filter(({ bounds }) => bounds.max > bounds.min);
	const { numbers = [], others = [] } = Object.groupBy(
		varying.length > 0 ? varying : all,
		(c) => (c.categoryLabels || c.isFloat64 ? "others" : "numbers"),
	);
	return [...numbers, ...others].slice(0, count).map((c) => c.name);
}

/**
 * Series configs for `columns` of one dataset added in one go, placed with
 * `pickYAxisId` and grouped onto shared axes by `similarRanges`.
 * @param {Pick<Dataset, "id" | "columns" | "data" | "rowCount">} ds
 * @param {readonly string[]} columns
 * @param {readonly SeriesConfig[]} existing
 * @param {readonly ({ id: string } & Range)[]} yAxes
 * @returns {SeriesConfig[]}
 */
export function buildSeriesForColumns(ds, columns, existing, yAxes) {
	/** @type {SeriesConfig[]} */
	const built = [];
	/** @type {{ axisId: string; range: Range }[]} */
	const groups = [];
	for (const col of columns) {
		const colData = ds.data[ds.columns.indexOf(col)];
		const isCategorical = !!colData?.categoryLabels;
		const bounds = isFiniteRange(colData?.bounds) ? colData.bounds : undefined;

		/** @type {string | undefined} */
		let yAxisId;
		if (!isCategorical && bounds) {
			const group = groups.find((g) => similarRanges(g.range, bounds));
			if (group) {
				yAxisId = group.axisId;
				group.range = {
					min: Math.min(group.range.min, bounds.min),
					max: Math.max(group.range.max, bounds.max),
				};
			}
		}
		if (!yAxisId) {
			yAxisId = pickYAxisId([...existing, ...built], yAxes, bounds);
			if (!isCategorical && bounds) {
				groups.push({ axisId: yAxisId, range: { ...bounds } });
			}
		}
		built.push(
			buildSeriesConfig(
				col,
				ds.id,
				existing.length + built.length,
				isCategorical,
				{
					yAxisId,
					pointCount: ds.rowCount,
				},
			),
		);
	}
	return built;
}

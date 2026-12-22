// Schemas of the persisted app state. Keep in sync with the interfaces in
// persistence.js: entries a schema rejects are dropped on load.
/** @import { AxisScale } from "../utils/axisScale.js" */
import { MAX_LINE_WIDTH, MIN_LINE_WIDTH } from "../utils/lineWidth.js";
import { logger } from "../utils/logger.js";
import * as z from "../utils/schema.js";
/** @import { ViewportState } from "./persistence.js" */

// Saved before log axes existed: no `scale`, which defaults to linear.
const AxisScaleSchema = z.withDefault(z.oneOf(["linear", "log"]), "linear");
// A log axis cannot show a range reaching 0 or below.
/** @param {{ scale: AxisScale; min: number }} a */
const logRangeValid = (a) => a.scale !== "log" || a.min > 0;

const XAxisConfigSchema = z.object(
	{
		id: z.string(),
		name: z.string(),
		min: z.number(),
		max: z.number(),
		showGrid: z.boolean(),
		xMode: z.oneOf(["date", "numeric", "categorical"]),
		scale: AxisScaleSchema,
	},
	logRangeValid,
);
const YAxisConfigSchema = z.object(
	{
		id: z.string(),
		name: z.string(),
		min: z.number(),
		max: z.number(),
		position: z.oneOf(["left", "right"]),
		color: z.string(),
		showGrid: z.boolean(),
		scale: AxisScaleSchema,
		title: z.optional(z.string()),
	},
	logRangeValid,
);
const SeriesConfigSchema = z.object({
	id: z.string(),
	sourceId: z.string(),
	name: z.string(),
	yColumn: z.string(),
	yAxisId: z.string(),
	pointStyle: z.oneOf(["circle", "square", "cross", "none"]),
	pointColor: z.string(),
	lineStyle: z.oneOf(["solid", "dashed", "dotted", "none"]),
	lineColor: z.string(),
	// Styling, like an axis range, must not cost the whole series config: a
	// width out of range (or from a newer build) falls back to the default.
	lineWidth: z.lenient(z.number(MIN_LINE_WIDTH, MAX_LINE_WIDTH)),
	hidden: z.optional(z.boolean()),
});
const ViewportSchema = z.object({
	xAxes: z.array(XAxisConfigSchema),
	yAxes: z.array(YAxisConfigSchema),
});
// Older persisted configs additionally carry an `axisTitles` object from a
// removed feature; unknown keys are dropped, so they load unchanged.
export const ConfigSchema = z.object({
	series: z.array(SeriesConfigSchema),
	legendVisible: z.boolean(),
	crosshairVisible: z.boolean(),
});
export const LegacyAppStateSchema = z.object({
	xAxes: z.array(XAxisConfigSchema),
	yAxes: z.array(YAxisConfigSchema),
	series: z.array(SeriesConfigSchema),
});

const DEFAULT_AXIS_RANGE = { min: 0, max: 100 };
const DEFAULT_LOG_AXIS_RANGE = { min: 1, max: 100 };

/**
 * An axis range is view state, not data: a bad one (e.g. the ±Infinity bounds
 * of an all-NaN column saved by an older build) must not cost the user their
 * whole series config. Non-finite ranges fall back to the default and entries
 * that are otherwise malformed are dropped; the store refills missing slots.
 * @template T
 * @param {unknown} raw
 * @param {z.Schema<T>} schema
 * @param {string} label
 * @returns {T[]}
 */
function sanitizeAxes(raw, schema, label) {
	if (!Array.isArray(raw)) return [];
	/** @type {T[]} */
	const out = [];
	for (const entry of /** @type {unknown[]} */ (raw)) {
		let candidate = entry;
		if (entry && typeof entry === "object") {
			const { min, max, scale } =
				/** @type {{ min?: unknown; max?: unknown; scale?: unknown }} */ (entry);
			if (scale === "log") {
				if (!(Number.isFinite(max) && /** @type {number} */ (min) > 0))
					candidate = { ...entry, ...DEFAULT_LOG_AXIS_RANGE };
			} else if (!(Number.isFinite(min) && Number.isFinite(max))) {
				candidate = { ...entry, ...DEFAULT_AXIS_RANGE };
			}
		}
		const parsed = schema.safeParse(candidate);
		if (parsed.success) out.push(parsed.data);
		if (!parsed.success || candidate !== entry)
			logger.warn("Repaired invalid saved axis", { label, entry });
	}
	return out;
}

/**
 * @param {unknown} raw
 * @returns {ViewportState}
 */
export function parseViewport(raw) {
	const v = ViewportSchema.safeParse(raw);
	if (v.success) return v.data;
	const r = /** @type {{ xAxes?: unknown; yAxes?: unknown }} */ (raw ?? {});
	return {
		xAxes: sanitizeAxes(r.xAxes, XAxisConfigSchema, "x"),
		yAxes: sanitizeAxes(r.yAxes, YAxisConfigSchema, "y"),
	};
}

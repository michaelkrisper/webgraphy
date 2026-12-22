// Back/forward stack of settled viewports (every x and y axis range). Undo
// deliberately ignores the viewport (see mergeViewport in graphStore), so
// this is the only way back to an earlier zoom.

/** @import { AxisScale } from "./axisScale.js" */

/**
 * @typedef {object} AxisRangeEntry
 * @property {string} id
 * @property {number} min
 * @property {number} max
 * @property {AxisScale} [scale]
 */

/**
 * The store's axis arrays are immutable, so a snapshot holds them by
 * reference: recording one copies nothing.
 * @typedef {object} ViewportSnapshot
 * @property {readonly AxisRangeEntry[]} xAxes
 * @property {readonly AxisRangeEntry[]} yAxes
 */

/** @typedef {Record<string, { min: number; max: number }>} RangeTargets */

export const ZOOM_HISTORY_LIMIT = 50;
/**
 * Settled viewports closer together than this are one step: a held arrow key
 * settles every frame, and a few quick wheel flicks are one zoom to the user.
 */
export const ZOOM_COALESCE_MS = 500;

export function createZoomHistory(
	limit = ZOOM_HISTORY_LIMIT,
	coalesceMs = ZOOM_COALESCE_MS,
) {
	/** @type {ViewportSnapshot[]} */
	const past = [];
	/** @type {ViewportSnapshot[]} */
	let future = [];
	let lastRecordAt = Number.NEGATIVE_INFINITY;

	/**
	 * Records the viewport a settled change moved away from. Returns false
	 * when the change merged into the previous step instead.
	 * @param {ViewportSnapshot} previous
	 * @param {number} now
	 * @returns {boolean}
	 */
	const record = (previous, now) => {
		future = [];
		const merge = past.length > 0 && now - lastRecordAt <= coalesceMs;
		lastRecordAt = now;
		if (merge) return false;
		past.push(previous);
		if (past.length > limit) past.shift();
		return true;
	};

	/**
	 * Pops the previous viewport, parking `current` for {@link forward}.
	 * @param {ViewportSnapshot} current
	 * @returns {ViewportSnapshot | undefined}
	 */
	const back = (current) => {
		const entry = past.pop();
		if (!entry) return undefined;
		future.push(current);
		// A change right after navigating is a new step, not part of the old one.
		lastRecordAt = Number.NEGATIVE_INFINITY;
		return entry;
	};

	/**
	 * @param {ViewportSnapshot} current
	 * @returns {ViewportSnapshot | undefined}
	 */
	const forward = (current) => {
		const entry = future.pop();
		if (!entry) return undefined;
		past.push(current);
		if (past.length > limit) past.shift();
		lastRecordAt = Number.NEGATIVE_INFINITY;
		return entry;
	};

	const clear = () => {
		past.length = 0;
		future = [];
		lastRecordAt = Number.NEGATIVE_INFINITY;
	};

	return {
		record,
		back,
		forward,
		clear,
		get canBack() {
			return past.length > 0;
		},
		get canForward() {
			return future.length > 0;
		},
	};
}

/** @typedef {ReturnType<typeof createZoomHistory>} ZoomHistory */

/**
 * @param {AxisRangeEntry} from
 * @param {AxisRangeEntry} to
 */
const usable = (from, to) =>
	Number.isFinite(from.min) &&
	Number.isFinite(from.max) &&
	from.min < from.max &&
	// A scale switch since the snapshot redefines what its range means.
	(from.scale ?? "linear") === (to.scale ?? "linear") &&
	(to.scale !== "log" || from.min > 0);

/**
 * Points the targets of every current axis at its range in `snapshot`, and
 * returns the ranges that actually changed (empty when nothing moves). Axes
 * whose scale changed since are left alone.
 * @param {ViewportSnapshot} snapshot
 * @param {ViewportSnapshot} current
 * @param {RangeTargets} targetX
 * @param {RangeTargets} targetY
 * @returns {{ x: RangeTargets; y: RangeTargets; changed: boolean }}
 */
export function restoreTargets(snapshot, current, targetX, targetY) {
	let changed = false;
	/**
	 * @param {readonly AxisRangeEntry[]} saved
	 * @param {readonly AxisRangeEntry[]} axes
	 * @param {RangeTargets} targets
	 */
	const apply = (saved, axes, targets) => {
		/** @type {RangeTargets} */
		const moved = {};
		const byId = new Map(saved.map((a) => [a.id, a]));
		for (const axis of axes) {
			const s = byId.get(axis.id);
			if (!s || !usable(s, axis)) continue;
			const t = targets[axis.id] ?? axis;
			if (t.min === s.min && t.max === s.max) continue;
			targets[axis.id] = { min: s.min, max: s.max };
			moved[axis.id] = { min: s.min, max: s.max };
			changed = true;
		}
		return moved;
	};
	const x = apply(snapshot.xAxes, current.xAxes, targetX);
	const y = apply(snapshot.yAxes, current.yAxes, targetY);
	return { x, y, changed };
}

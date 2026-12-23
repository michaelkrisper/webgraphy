// The decimated copies of a series, kept as long as they are of use.

import { fromScale, toScale } from "../utils/axisScale.js";
import { findFirstGE } from "../utils/binarySearch.js";
import { decimate } from "../utils/decimation.js";

/** @import { Runs } from "../utils/decimation.js" */

/**
 * @typedef {object} Level
 * @property {Float32Array} x
 * @property {Float32Array} y
 * @property {Runs} runs
 * @property {number} width of a bucket
 * @property {number} min what it covers
 * @property {number} max
 */

/** Of the whole series, as each is small. */
const MAX_LEVELS = 12;

/**
 * Two kinds are kept: some levels of the whole series, from which coarser ones
 * are made without looking at the samples again, and one of a window wider than
 * the visible one, for when the view is too narrow for that.
 */
export class Levels {
	/** Of the whole series, by bucket width. @type {Map<number, Level>} */
	whole = new Map();
	/** @type {Level | null} */
	window = null;
	log = false;

	/**
	 * @param {Float32Array} x sorted
	 * @param {Float32Array} y
	 * @param {Runs} runs
	 * @param {number} ref added to x
	 * @param {(level: Level) => void} drop hears of a level no longer kept
	 */
	constructor(x, y, runs, ref, drop) {
		this.x = x;
		this.y = y;
		this.runs = runs;
		this.ref = ref;
		this.drop = drop;
	}

	/**
	 * A level for the view from `min` to `max` with at least `buckets` buckets.
	 * The width is a power of two, so that zooming seldom needs a new level and
	 * the same extremes stay in the picture.
	 * @param {number} min
	 * @param {number} max
	 * @param {number} buckets
	 * @param {boolean} log
	 * @param {boolean} moving takes one up to four times finer or coarser,
	 *   rather than stop to make a new one
	 * @returns {Level}
	 */
	get(min, max, buckets, log, moving) {
		if (log !== this.log) this.clear();
		this.log = log;
		const lo = toScale(min, log);
		const hi = toScale(max, log);
		const width = 2 ** Math.floor(Math.log2((hi - lo) / buckets));

		const near = this.nearest(width, min, max);
		if (near && (near.width === width || (moving && octaves(near, width) <= 2)))
			return near;

		for (const factor of [2, 4, 8]) {
			const finer = this.whole.get(width / factor);
			if (finer) return this.make(finer, width, -Infinity, Infinity);
		}
		// Half a view more on each side, to pan in.
		const pad = (hi - lo) / 2;
		const { x, ref } = this;
		const first = x[log ? findFirstGE(x, Number.MIN_VALUE, ref) : 0] + ref;
		const span = toScale(x[x.length - 1] + ref, log) - toScale(first, log);
		return span <= 4 * (hi - lo)
			? this.make(this, width, -Infinity, Infinity)
			: this.make(this, width, fromScale(lo - pad, log), fromScale(hi + pad, log));
	}

	/**
	 * @param {number} width
	 * @param {number} min
	 * @param {number} max
	 */
	nearest(width, min, max) {
		/** @type {Level | null} */
		let best = null;
		for (const level of [this.window, ...this.whole.values()]) {
			if (!level || level.min > min || level.max < max) continue;
			if (!best || octaves(level, width) < octaves(best, width)) best = level;
		}
		return best;
	}

	/**
	 * @param {{ x: Float32Array, y: Float32Array, runs: Runs }} source
	 * @param {number} width
	 * @param {number} min
	 * @param {number} max
	 */
	make({ x, y, runs }, width, min, max) {
		/** @type {Level} */
		const level = {
			...decimate(x, y, runs, this.ref, min, max, width, this.log),
			width,
			min,
			max,
		};
		if (min === -Infinity) {
			this.whole.set(width, level);
			if (this.whole.size > MAX_LEVELS) {
				const finest = Math.min(...this.whole.keys());
				this.drop(/** @type {Level} */ (this.whole.get(finest)));
				this.whole.delete(finest);
			}
		} else {
			if (this.window) this.drop(this.window);
			this.window = level;
		}
		return level;
	}

	clear() {
		if (this.window) this.drop(this.window);
		this.window = null;
		this.whole.forEach(this.drop);
		this.whole.clear();
	}
}

/**
 * How many times twice as fine or coarse a level is.
 * @param {Level} level
 * @param {number} width
 */
const octaves = (level, width) => Math.abs(Math.log2(level.width / width));

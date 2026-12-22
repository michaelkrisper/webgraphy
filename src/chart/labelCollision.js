/**
 * Horizontal collision culling for label rows whose texts can crowd each
 * other (the date-axis period row). Text widths are only known where the
 * labels are rasterized (labelAtlas.js), so buildLabels tags such a row with
 * a `cullGroup` and the renderer feeds every label through a LabelCuller as
 * it measures it. List order is priority: within a group, a label is dropped
 * when its extent comes within MIN_GAP of an already accepted one.
 */

/** @import { RenderLabel } from "./rendererCore.js" */

/** Minimum free space (CSS px) between two labels of one group. */
export const LABEL_MIN_GAP = 4;

/**
 * Horizontal [left, right] extent of a label incl. its bg/separator chrome.
 * @param {Pick<RenderLabel, "x" | "align" | "bg" | "tick">} l
 * @param {number} width
 * @returns {[number, number]}
 */
export function labelExtent(l, width) {
	let left =
		l.align === "center"
			? l.x - width / 2
			: l.align === "right"
				? l.x - width
				: l.x;
	let right = left + width;
	// Mirrors the chrome quads drawn by rendererCore.drawLabels.
	if (l.bg) {
		left -= 2;
		right += 2;
	}
	if (l.tick) {
		left = Math.min(left, l.tick.x - 1);
		right = Math.max(right, l.tick.x + 1);
	}
	return [left, right];
}

export class LabelCuller {
	/** @private @readonly @type {Map<string, number[]>} */
	kept = new Map();

	/** @returns {void} */
	reset() {
		for (const spans of this.kept.values()) spans.length = 0;
	}

	/**
	 * Whether `l` (text `width` CSS px wide) should be drawn.
	 * @param {RenderLabel} l
	 * @param {number} width
	 * @returns {boolean}
	 */
	accept(l, width) {
		if (l.cullGroup === undefined) return true;
		const [a, b] = labelExtent(l, width);
		let spans = this.kept.get(l.cullGroup);
		if (!spans) {
			spans = [];
			this.kept.set(l.cullGroup, spans);
		}
		for (let i = 0; i < spans.length; i += 2) {
			if (a < spans[i + 1] + LABEL_MIN_GAP && b + LABEL_MIN_GAP > spans[i]) {
				return false;
			}
		}
		spans.push(a, b);
		return true;
	}
}

/**
 * Labels that survive culling, given a text-width measure.
 * @param {readonly RenderLabel[]} labels
 * @param {(l: RenderLabel) => number} measure
 * @returns {RenderLabel[]}
 */
export function cullLabels(labels, measure) {
	const culler = new LabelCuller();
	return labels.filter((l) => culler.accept(l, measure(l)));
}

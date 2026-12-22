/** @import { SeriesConfig } from "../services/persistence.js" */

/** Series line widths, in CSS px. `SeriesConfig.lineWidth` absent means 1. */
export const DEFAULT_LINE_WIDTH = 1;
export const MIN_LINE_WIDTH = 0.5;
export const MAX_LINE_WIDTH = 10;

/**
 * @param {Pick<SeriesConfig, "lineWidth">} s
 * @returns {number}
 */
export const lineWidthOf = (s) => s.lineWidth ?? DEFAULT_LINE_WIDTH;

/**
 * The default is stored as absent, so choosing it on a new series is no edit.
 * @param {number} width
 * @returns {Pick<SeriesConfig, "lineWidth">}
 */
export const lineWidthUpdate = (width) => ({
	lineWidth: width === DEFAULT_LINE_WIDTH ? undefined : width,
});

/**
 * A highlighted line stays visibly bolder than its own width.
 * @param {number} width
 * @returns {number}
 */
export const highlightedLineWidth = (width) => Math.max(2.5, width + 1.5);

/**
 * Dash and gap lengths grow with the width so wide dashed and dotted lines
 * keep their rhythm; thinner than the default keeps the default pattern.
 * @param {number} width
 * @returns {number}
 */
export const dashScale = (width) => Math.max(1, width);

/**
 * Legend swatches are 10 px tall; wider lines are drawn capped.
 * @param {Pick<SeriesConfig, "lineWidth">} s
 * @returns {number}
 */
export const legendLineWidth = (s) => Math.min(lineWidthOf(s), 3);

/** @import { YAxisConfig } from "../services/persistence.js" */
/** @import { AxisScale } from "../utils/axisScale.js" */
/** @import { SecondaryLabel, TimeTick } from "../utils/time.js" */

/**
 * @typedef {(
 *   | { result: number[]; step: number; precision: number; isXDate: false; secondaryLabels?: undefined; minorTicks?: number[] }
 *   | { result: TimeTick[]; isXDate: true; secondaryLabels: SecondaryLabel[]; step?: undefined; precision?: undefined; minorTicks?: undefined }
 * )} XTicks
 */

/**
 * @typedef {object} XAxisLayout
 * @property {string} id
 * @property {number} min
 * @property {number} max
 * @property {XTicks} ticks
 * @property {string} title
 * @property {string} color
 * @property {boolean} showGrid
 * @property {AxisScale} [scale] Absent = linear.
 * @property {string[]} [categoryLabels] If set, axis tick labels are categorical.
 *   Default mapping: tick value t maps to categoryLabels[Math.round(t)].
 *   If categoryTicks is provided, the i-th label corresponds to categoryTicks[i].
 * @property {number[]} [categoryTicks]
 */

/**
 * @typedef {object} YAxisLayoutOwn
 * @property {number[]} ticks
 * @property {number} precision
 * @property {number} actualStep
 * @property {number[]} [minorTicks] Log axes: unlabelled ticks between the labelled ones.
 * @property {string[]} [categoryLabels] If set, axis tick labels are categorical: tick value t maps to categoryLabels[Math.round(t)].
 */

/** @typedef {YAxisConfig & YAxisLayoutOwn} YAxisLayout */

/**
 * @typedef {object} XAxisMetrics
 * @property {string} id
 * @property {number} height
 * @property {number} labelBottom
 * @property {number} secLabelBottom
 * @property {number} titleBottom
 * @property {number} cumulativeOffset
 */

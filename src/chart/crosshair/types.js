/**
 * @import {
 *   Dataset,
 *   SeriesConfig,
 *   XAxisConfig,
 *   YAxisConfig,
 * } from "../../services/persistence.js"
 */

/**
 * @typedef {object} SeriesMetadata
 * @property {SeriesConfig} series
 * @property {Dataset} ds
 * @property {YAxisConfig} axis
 * @property {XAxisConfig} xAxis
 * @property {number} xIdx
 * @property {number} yIdx
 * @property {{ data: Float32Array; refPoint: number; categoryLabels?: string[] }} xCol
 * @property {{ data: Float32Array; refPoint: number; categoryLabels?: string[] }} yCol
 */

/**
 * @typedef {object} SnapItem
 * @property {string} seriesId
 * @property {string} label
 * @property {number} value
 * @property {number} xValue World x of this series' snapped sample (its own x axis).
 * @property {string} xAxisId
 * @property {string} yAxisId
 * @property {string} [valueLabel]
 * @property {string} color
 * @property {number} yScreen
 * @property {number} xScreen
 * @property {string} pointStyle
 * @property {string} lineStyle
 */

/**
 * @typedef {object} SnapGroup
 * @property {string} xLabel
 * @property {string} xAxisName
 * @property {SnapItem[]} items
 */

/**
 * @typedef {object} SnapResult
 * @property {number} snapScreenX
 * @property {number} snapX World x of the closest sample overall, on axis `snapXAxisId`.
 * @property {string} snapXAxisId
 * @property {SnapGroup[]} entries
 */

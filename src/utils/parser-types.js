/**
 * @typedef {object} ColumnConfigEntry
 * @property {number} index
 * @property {string} [name]
 * @property {"numeric" | "date" | "categorical" | "ignore"} [type]
 * @property {string} [dateFormat]
 */

/**
 * @typedef {object} ParseSettings
 * @property {string} [delimiter]
 * @property {string} [decimalPoint]
 * @property {number} [startRow]
 * @property {string} [commentChar]
 * @property {ColumnConfigEntry[]} [columnConfigs]
 * @property {string} [xAxisColumn]
 * @property {string[]} [splitByColumns]
 */

/**
 * @typedef {object} ParserResult
 * @property {string[]} columns
 * @property {number} rowCount
 * @property {Float64Array[]} data
 * @property {Map<string, number>[]} categoricalMaps
 */

/**
 * @typedef {object} ParseConfig
 * @property {string} [type]
 * @property {string} [dateFormat]
 */

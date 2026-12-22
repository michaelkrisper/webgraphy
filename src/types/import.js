/** @typedef {"numeric" | "date" | "categorical" | "ignore"} ColumnType */

/**
 * @typedef {object} ColumnConfig
 * @property {number} index
 * @property {string} name
 * @property {ColumnType} type
 * @property {string} [dateFormat]
 */

/**
 * @typedef {object} ImportSettings
 * @property {string} delimiter
 * @property {string} decimalPoint
 * @property {number} startRow
 * @property {string} commentChar
 * @property {ColumnConfig[]} columnConfigs
 * @property {string} [xAxisColumn]
 * @property {string[]} [splitByColumns] If set, parser splits rows by the combined values of these categorical
 *   columns, producing one Dataset per distinct combination. The split
 *   columns are excluded from the resulting datasets' columns.
 */

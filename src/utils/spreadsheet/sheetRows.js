/** @typedef {{ csv: string, headEnd: number }} SheetCsv `headEnd`: length of the first rows, for the preview */

/** What spreadsheet programs allow; anything beyond is a broken file. */
const MAX_ROWS = 1_048_576;
export const MAX_COLUMNS = 16_384;
/** Commas alone would exceed the longest string the browser can hold. */
const MAX_CELLS = 2 ** 28;
/** A little less than that string. */
const MAX_LENGTH = 5e8;

/**
 * Quotes a cell where CSV needs it.
 * @param {string} text
 */
export const csvCell = (text) =>
	/[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;

/** Collects the rows of a sheet as CSV text. */
export class SheetRows {
	/** @type {string[]} CSV of each row, from column A to its last filled cell. */
	#rows = [];
	/** @type {number[]} Number of cells in each of `#rows`. */
	#widths = [];
	#firstRow = Infinity;
	#firstColumn = Infinity;
	#width = 0;
	#length = 0;

	/**
	 * Makes the output start here even when the first cells are blank.
	 * @param {number} row
	 * @param {number} column
	 */
	startAt(row, column) {
		this.#firstRow = Math.min(this.#firstRow, row);
		this.#firstColumn = Math.min(this.#firstColumn, column);
	}

	/**
	 * @param {number} row
	 * @param {string[]} cells CSV cells from column A; a hole is blank
	 * @param {number} [repeat] number of rows with these cells
	 */
	add(row, cells, repeat = 1) {
		let width = Math.min(cells.length, MAX_COLUMNS);
		while (width > 0 && !cells[width - 1]) width--;
		if (width === 0 || !(row >= 0)) return;
		const first = cells.findIndex((cell) => cell);
		this.startAt(row, first);
		this.#width = Math.max(this.#width, width);
		const csv = cells.slice(0, width).join(",");
		const end = Math.min(row + repeat, MAX_ROWS);
		this.#length += csv.length * Math.max(0, end - row);
		if (this.#length > MAX_LENGTH) {
			throw new Error("The sheet is too large: it holds too much text.");
		}
		for (let r = row; r < end; r++) {
			this.#rows[r] = csv;
			this.#widths[r] = width;
		}
	}

	/**
	 * @param {number} headRows
	 * @returns {SheetCsv}
	 */
	toCsv(headRows) {
		const end = this.#rows.length;
		const from = this.#firstColumn;
		const width = this.#width;
		if (end === 0) return { csv: "", headEnd: 0 };
		if ((end - this.#firstRow) * (width - from) > MAX_CELLS) {
			throw new Error(
				`The sheet is too large: its cells spread over ${end} rows and ${width} columns.`,
			);
		}
		const blank = ",".repeat(width - from - 1);
		const lines = [];
		let headEnd = 0;
		for (let r = this.#firstRow; r < end; r++) {
			const row = this.#rows[r];
			const line =
				row === undefined
					? blank
					: row.slice(from) + ",".repeat(width - this.#widths[r]);
			if (lines.length < headRows) headEnd += line.length + 1;
			lines.push(line);
		}
		return { csv: lines.join("\n"), headEnd: headEnd - 1 };
	}
}

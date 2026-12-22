// What the formula field knows about the text in it: completions, the function
// around the cursor, brackets. No DOM.

import {
	CONSTANTS,
	displayName,
	FUNCTION_BY_NAME,
	FUNCTIONS,
} from "../utils/formulaFunctions.js";

/** @import { FormulaFunctionMeta } from "../utils/formulaFunctions.js" */

/**
 * @typedef {object} Suggestion
 * @property {"column" | "function" | "constant"} kind
 * @property {string} label
 * @property {string} insert
 * @property {string} detail
 * @property {string} [signature]
 */

/** @type {Readonly<Record<string, string>>} */
export const BRACKETS = { "(": ")", "[": "]" };

/** The unfinished column reference or name that ends at the cursor.
 * @param {string} before */
function partialAt(before) {
	const column = before.match(/\[([^\]]*)$/)?.[1];
	if (column !== undefined) return { column };
	return { name: before.match(/[a-zA-Z_][a-zA-Z0-9_]*$/)?.[0] };
}

/**
 * @param {string} text
 * @param {number} cursor
 * @param {readonly string[]} columns
 * @returns {Suggestion[]}
 */
export function completions(text, cursor, columns) {
	const { column, name } = partialAt(text.slice(0, cursor));
	const typed = (column ?? name ?? "").toLowerCase();
	/** @param {string} candidate */
	const matches = (candidate) => candidate.toLowerCase().startsWith(typed);
	if (column !== undefined) {
		return columns
			.filter(matches)
			.slice(0, 8)
			.map((c) => ({
				kind: "column",
				label: c,
				insert: `${c}]`,
				detail: "column",
			}));
	}
	if (!typed) return [];
	/** @type {Suggestion[]} */
	const constants = CONSTANTS.filter((c) => matches(c.name)).map((c) => ({
		kind: "constant",
		label: c.name,
		insert: c.name,
		detail: c.description,
	}));
	/** @type {Suggestion[]} */
	const functions = FUNCTIONS.filter((f) => matches(displayName(f))).map(
		(f) => ({
			kind: "function",
			label: displayName(f),
			insert: `${displayName(f)}(`,
			detail: f.description,
			signature: f.signature,
		}),
	);
	return [...constants, ...functions].slice(0, 10);
}

/**
 * Where a completion starts replacing: at the beginning of what was typed.
 * @param {string} text
 * @param {number} cursor
 */
export function completionStart(text, cursor) {
	const { column, name } = partialAt(text.slice(0, cursor));
	return cursor - (column ?? name ?? "").length;
}

/**
 * The function whose arguments the cursor is in.
 * @param {string} text
 * @param {number} cursor
 * @returns {FormulaFunctionMeta | null}
 */
export function functionAround(text, cursor) {
	let depth = 0;
	for (let i = cursor - 1; i >= 0; i--) {
		if (text[i] === ")") depth++;
		else if (text[i] === "(" && depth-- === 0) {
			const name = text
				.slice(0, i)
				.match(/[a-zA-Z0-9_]+$/)?.[0]
				.toLowerCase();
			return name ? describedBy(name) : null;
		}
	}
	return null;
}

/**
 * Also knows the older short forms (avg5, avg5s, avgdayc, …).
 * @param {string} name
 */
function describedBy(name) {
	const current = /^avg\d+[lcr]?$/.test(name)
		? "rolling"
		: /^avg\d+[smhd][lcr]?$/.test(name)
			? "rollingtime"
			: /^(avg|sum)(day|hour|minute|second)[lcr]$/.test(name)
				? name.slice(0, -1)
				: name;
	return FUNCTION_BY_NAME.get(name) ?? FUNCTION_BY_NAME.get(current) ?? null;
}

/**
 * Adds the closing brackets missing at the end.
 * @param {string} formula
 */
export function closeBrackets(formula) {
	/** @type {string[]} */
	const open = [];
	for (const char of formula) {
		if (BRACKETS[char]) open.push(BRACKETS[char]);
		else if (char === ")" || char === "]") open.pop();
	}
	return formula + open.reverse().join("");
}

// The searchable list of functions and constants in the formula dialog.

import {
	CONSTANTS,
	displayName,
	FUNCTIONS,
} from "../utils/formulaFunctions.js";
import { el, own } from "./dom.js";
import { view } from "./view.js";

/** @import { FormulaCategory } from "../utils/formulaFunctions.js" */

/** @type {readonly (readonly [FormulaCategory, string])[]} */
const CATEGORIES = [
	["math", "Math"],
	["trig", "Trigonometry"],
	["stat", "Aggregates"],
	["rolling", "Rolling / smoothing"],
	["row", "Row-relative"],
	["time", "Time buckets"],
	["logic", "Logic"],
	["regression", "Regression"],
	["constant", "Constants"],
];

/**
 * @param {(text: string) => void} insert an open bracket at the end marks a function
 */
export function formulaReference(insert) {
	let search = "";
	/** @type {string} */
	let category = "all";

	/**
	 * @param {string} title
	 * @param {readonly { shown: string, inserted: string, description: string }[]} items
	 */
	const section = (title, items) =>
		items.length > 0 &&
		el(
			"section",
			{ key: title, class: "formula-ref-section" },
			el("h3", { class: "formula-ref-section-title" }, title),
			el(
				"ul",
				{ class: "formula-ref-list" },
				items.map(({ shown, inserted, description }) =>
					el(
						"li",
						{ key: shown, class: "formula-ref-item" },
						el(
							"button",
							{
								type: "button",
								class: "formula-ref-insert",
								title: `Insert ${inserted}${inserted.endsWith("(") ? "…)" : ""}`,
								"aria-description": `${description.replace(/\.$/, "")}. Inserts ${inserted} into the formula`,
								onclick: () => insert(inserted),
							},
							el("code", null, shown),
						),
						el("span", { class: "formula-ref-desc" }, description),
					),
				),
			),
		);

	const { node, refresh } = view(() => {
		const wanted = search.trim().toLowerCase();
		/** @param {string} text */
		const matches = (text) => text.toLowerCase().includes(wanted);
		const constants = CONSTANTS.filter(
			(c) =>
				(category === "all" || category === "constant") &&
				(matches(c.name) || matches(c.description)),
		);
		const functions = FUNCTIONS.filter(
			(f) =>
				(category === "all" || category === f.category) &&
				matches(`${displayName(f)} ${f.signature} ${f.description}`),
		);
		return el(
			"div",
			{ class: "formula-ref" },
			el(
				"div",
				{ class: "formula-ref-toolbar" },
				el("input", {
					type: "search",
					class: "formula-ref-search",
					placeholder: "Search functions… (e.g. ‘rolling’, ‘log’)",
					"aria-label": "Search formula functions",
					"aria-description": "Filters the list by name, signature and description",
					value: search,
					oninput: (/** @type {Event} */ event) => {
						search = /** @type {HTMLInputElement} */ (event.target).value;
						refresh();
					},
				}),
				el(
					"select",
					{
						class: "formula-ref-filter",
						"aria-label": "Filter by category",
						"aria-description": "Lists only the functions of one category",
						value: category,
						onchange: (/** @type {Event} */ event) => {
							category = /** @type {HTMLSelectElement} */ (event.target).value;
							refresh();
						},
					},
					el("option", { value: "all" }, "All categories"),
					CATEGORIES.map(([id, label]) => el("option", { value: id }, label)),
				),
			),
			el(
				"div",
				{ class: "formula-ref-body" },
				section(
					"Constants",
					constants.map((c) => ({
						shown: c.name,
						inserted: c.name,
						description: c.description,
					})),
				),
				CATEGORIES.map(([id, label]) =>
					section(
						label,
						functions
							.filter((f) => f.category === id)
							.map((f) => ({
								shown: f.signature,
								inserted: `${displayName(f)}(`,
								description: f.description,
							})),
					),
				),
				constants.length + functions.length === 0 &&
					el(
						"div",
						{ class: "formula-ref-empty" },
						`No functions match “${search}”.`,
					),
			),
		);
	});
	return own(node);
}

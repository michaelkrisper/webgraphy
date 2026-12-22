import { AlertCircle, Check } from "../icons/iconData.js";
import { graphStore } from "../store/graphStore.js";
import { compileFormula, matchRegressionFormula } from "../utils/formula.js";
import { button, openDialog, primaryButton } from "./dialog.js";
import { el, own } from "./dom.js";
import { formulaReference } from "./formulaReference.js";
import {
	BRACKETS,
	closeBrackets,
	completionStart,
	completions,
	functionAround,
} from "./formulaText.js";
import { icon } from "./icon.js";
import "./formula.css";

/** @import { Dataset } from "../services/persistence.js" */
/** @import { Suggestion } from "./formulaText.js" */

/**
 * @param {string} formula
 * @param {string[]} columns
 * @returns {{ message?: string, at?: number }}
 */
function check(formula, columns) {
	if (!formula.trim()) return {};
	const regression = matchRegressionFormula(formula);
	if (!regression) {
		const { error, errorPos } = compileFormula(formula, columns);
		return error ? { message: error, at: errorPos } : {};
	}
	if ("error" in regression) return { message: regression.error };
	const { column } = regression;
	return columns.some((c) => c === column || c.endsWith(`: ${column}`))
		? {}
		: { message: `Column not found: ${column}` };
}

/**
 * Adds a calculated column to the dataset, or edits the given one.
 * @param {Dataset} dataset
 * @param {{ name: string, formula: string }} [edited]
 */
export function openFormulaDialog(dataset, edited) {
	const { columns } = dataset;
	let name = edited?.name ?? "";
	// Until then the name follows the formula.
	let nameTyped = edited !== undefined;
	let error = "";
	let calculating = false;
	/** @type {HTMLElement | null} */
	let reference = null;
	/** @type {Suggestion[]} */
	let suggestions = [];
	let selected = 0;

	/** The formula lives in the field itself. */
	const field = own(
		el("textarea", {
			id: "formula",
			class: "calc-formula-input",
			"aria-description":
				"Refer to columns as [Column Name]; suggestions appear while typing",
			placeholder: "e.g. if([Temperature] > 100, [Temperature] - 273.15, 0)",
			value: edited?.formula ?? "",
			oninput: () => {
				suggestions = completions(field.value, field.selectionStart, columns);
				selected = 0;
				dialog.refresh();
			},
			onkeydown: onKeyDown,
		}),
	);
	// The signature hint follows the cursor.
	field.addEventListener("selectionchange", () => dialog.refresh());

	/**
	 * @param {string} text
	 * @param {number} from
	 * @param {number} to
	 * @param {number} cursor offset in the inserted text
	 */
	function replace(text, from, to, cursor) {
		field.setRangeText(text, from, to);
		field.setSelectionRange(from + cursor, from + cursor);
		field.focus();
		suggestions = [];
		dialog.refresh();
	}

	/** @param {string} text an open bracket at the end is closed behind the cursor */
	function insert(text) {
		const at = field.selectionEnd;
		const closed = text.endsWith("(") ? `${text})` : text;
		replace(closed, at, at, text.length);
	}

	/** @param {Suggestion} suggestion */
	function complete({ insert: text, kind }) {
		const cursor = field.selectionStart;
		const closing = kind === "function" && field.value[cursor] !== ")" ? ")" : "";
		const start = completionStart(field.value, cursor);
		replace(text + closing, start, cursor, text.length);
	}

	/** @param {KeyboardEvent} event */
	function onKeyDown(event) {
		const { key } = event;
		const { value, selectionStart, selectionEnd } = field;
		if (BRACKETS[key]) {
			const inside = value.slice(selectionStart, selectionEnd);
			const text = key + inside + BRACKETS[key];
			replace(text, selectionStart, selectionEnd, text.length - 1);
			if (key === "[") {
				suggestions = completions(field.value, field.selectionStart, columns);
				selected = 0;
			}
		} else if ((key === ")" || key === "]") && value[selectionStart] === key) {
			// Already there: step over it.
			field.setSelectionRange(selectionStart + 1, selectionStart + 1);
			dialog.refresh();
		} else if (suggestions.length === 0) {
			return;
		} else if (key === "ArrowDown") {
			selected = Math.min(selected + 1, suggestions.length - 1);
			dialog.refresh();
		} else if (key === "ArrowUp") {
			selected = Math.max(selected - 1, 0);
			dialog.refresh();
		} else if (key === "Tab" || key === "Enter") {
			complete(suggestions[selected]);
		} else if (key === "Escape") {
			suggestions = [];
			dialog.refresh();
		} else {
			return;
		}
		event.preventDefault();
	}

	async function submit() {
		const columnName = (nameTyped ? name : field.value).trim();
		const formula = closeBrackets(field.value.trim());
		error = !columnName
			? "Please enter a column name."
			: !formula
				? "Please enter a formula."
				: "";
		if (!error) {
			field.value = formula;
			calculating = true;
			dialog.refresh();
			try {
				const result = await graphStore
					.getState()
					.addCalculatedColumn(dataset.id, columnName, formula, edited?.name);
				if (result.success) {
					dialog.close();
					return;
				}
				error = result.error || "Calculation failed";
			} catch (reason) {
				error =
					reason instanceof Error ? reason.message : "An unexpected error occurred";
			}
			calculating = false;
		}
		dialog.refresh();
	}

	const nameField = () =>
		el(
			"div",
			{ class: "calc-field" },
			el("label", { for: "col-name", class: "calc-label" }, "Column name"),
			el("input", {
				id: "col-name",
				type: "text",
				class: "calc-input",
				"aria-description": "Follows the formula until you type a name of your own",
				placeholder: "e.g. Adjusted Temperature",
				maxlength: 50,
				value: nameTyped ? name : field.value,
				oninput: (/** @type {Event} */ event) => {
					name = /** @type {HTMLInputElement} */ (event.target).value;
					nameTyped = true;
				},
			}),
		);

	/** @param {ReturnType<typeof check>} problem */
	const status = ({ message, at = -1 }) => {
		if (message) {
			return el(
				"div",
				{ class: "calc-formula-msg calc-formula-msg--error" },
				at >= 0 && el("span", { class: "calc-formula-msg-pos" }, `col ${at + 1}:`),
				` ${message}`,
			);
		}
		const around = functionAround(field.value, field.selectionStart);
		return [
			around &&
				el(
					"div",
					{ class: "calc-sig-hint" },
					el("code", { class: "calc-sig-hint-sig" }, around.signature),
					el("span", { class: "calc-sig-hint-desc" }, around.description),
				),
			field.value.trim() &&
				el(
					"div",
					{ class: "calc-formula-msg calc-formula-msg--ok" },
					"✓ Valid formula",
				),
		];
	};

	const suggestionList = () =>
		suggestions.length > 0 &&
		el(
			"div",
			{
				key: "suggestions",
				class: "calc-suggestions",
				role: "listbox",
				"aria-label": "Suggestions",
			},
			suggestions.map((s, i) =>
				el(
					"button",
					{
						type: "button",
						role: "option",
						tabindex: -1,
						class: `calc-suggestion-item calc-suggestion-item--${s.kind}${i === selected ? " calc-suggestion-item--active" : ""}`,
						"aria-selected": i === selected,
						"aria-description": "Inserts it into the formula at the cursor",
						// Before the press takes the focus from the field.
						onmousedown: (/** @type {Event} */ event) => {
							event.preventDefault();
							complete(s);
						},
					},
					el("span", { class: "calc-suggestion-label" }, s.label),
					s.signature && el("span", { class: "calc-suggestion-sig" }, s.signature),
					el("span", { class: "calc-suggestion-detail" }, s.detail),
				),
			),
		);

	const dialog = openDialog(() => {
		const problem = check(field.value, columns);
		field.classList.toggle("calc-formula-input--error", !!problem.message);
		field.classList.toggle(
			"calc-formula-input--ok",
			!problem.message && field.value.trim() !== "",
		);
		return {
			title: edited ? "Edit Calculated Column" : "Add Calculated Column",
			class: "calc-dialog",
			body: el(
				"form",
				{
					id: "formula-form",
					onsubmit: (/** @type {Event} */ event) => {
						event.preventDefault();
						void submit();
					},
				},
				nameField(),
				el(
					"div",
					{ class: "calc-formula-wrapper" },
					el(
						"div",
						{ class: "calc-formula-header" },
						el("label", { for: "formula", class: "calc-label" }, "Formula"),
						el(
							"button",
							{
								type: "button",
								class: "calc-ref-toggle",
								"aria-expanded": reference !== null,
								"aria-description":
									"Searchable list of the functions and constants to insert",
								onclick: () => {
									reference = reference ? null : formulaReference(insert);
									dialog.refresh();
								},
							},
							reference ? "Hide reference" : "Function reference",
						),
					),
					field,
					status(problem),
					suggestionList(),
				),
				el(
					"div",
					{ class: "calc-field" },
					el(
						"div",
						{ class: "calc-shortcuts-label" },
						"Available Columns (click to insert)",
					),
					el(
						"div",
						{ class: "calc-col-list" },
						columns.map((column) =>
							el(
								"button",
								{
									type: "button",
									class: "calc-col-btn",
									title: column,
									"aria-description": `Inserts [${column}] into the formula at the cursor`,
									onclick: () => insert(`[${column}]`),
								},
								column,
							),
						),
					),
				),
				reference,
				error &&
					el(
						"div",
						{ class: "calc-error", role: "alert" },
						icon(AlertCircle, 16),
						el("span", null, error),
					),
			),
			footer: [
				button(
					"Cancel",
					"Closes the dialog without saving the column",
					() => dialog.close(),
					{ disabled: calculating },
				),
				primaryButton(
					calculating
						? [
								el("span", { class: "calc-spinner" }),
								el("span", null, "Calculating..."),
							]
						: [
								icon(Check, 18),
								el("span", null, edited ? "Save Column" : "Create Column"),
							],
					edited
						? "Recalculates the column with this name and formula"
						: `Calculates the column and adds it to ${dataset.name}`,
					undefined,
					{
						type: "submit",
						form: "formula-form",
						disabled: calculating || !!problem.message,
					},
				),
			],
		};
	});
}

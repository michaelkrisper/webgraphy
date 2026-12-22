// Typing the exact range of an axis.

import { graphStore } from "../store/graphStore.js";
import { formatAxisValue, validateAxisRange } from "../utils/axisRange.js";
import { SHORTCUTS, shortcutHint } from "../utils/shortcuts.js";
import { el } from "./dom.js";
import { closePopover, togglePopover } from "./popover.js";
import { moveTo, targetOf } from "./viewport.js";
import "./axisRange.css";

/** @import { Kind } from "./viewport.js" */

const ERROR_ID = "axis-range-error";

/**
 * @param {HTMLElement} source the zone of the axis
 * @param {Kind} kind
 * @param {string} id
 */
export function editAxisRange(source, kind, id) {
	const { xAxes, yAxes } = graphStore.getState();
	const xAxis = kind === "x" && xAxes.find((a) => a.id === id);
	const axis = xAxis || yAxes.find((a) => a.id === id);
	if (!axis) return;
	const isDate = !!xAxis && xAxis.xMode === "date";
	const log = axis.scale === "log";
	const name = `${kind.toUpperCase()} axis ${id.replace(/^axis-/, "")}`;

	const error = el("div", { id: ERROR_ID, class: "axis-range-error" });
	/** @param {"Lower" | "Upper"} end @param {number} value */
	const input = (end, value) =>
		el("input", {
			class: "axis-range-input",
			value: formatAxisValue(value, isDate),
			spellcheck: "false",
			autocomplete: "off",
			"aria-description": `${end} end of the range: ${
				isDate ? "a number or a date like 2024-03-05 12:30" : "a number"
			}${log ? ", above 0 on this log axis" : ""}`,
			oninput: () => complain(null),
		});
	const { min, max } = targetOf(kind, id);
	const fields = { min: input("Lower", min), max: input("Upper", max) };

	/** @param {{ field: "min" | "max", error: string } | null} problem */
	function complain(problem) {
		error.textContent = problem?.error ?? "";
		error.role = problem ? "alert" : null;
		for (const field of Object.values(fields)) {
			field.removeAttribute("aria-invalid");
			field.removeAttribute("aria-describedby");
		}
		if (!problem) return;
		const field = fields[problem.field];
		field.setAttribute("aria-invalid", "true");
		field.setAttribute("aria-describedby", ERROR_ID);
		field.focus();
	}

	togglePopover(
		source,
		`Range of ${name}`,
		el(
			"form",
			{
				class: "axis-range-form",
				novalidate: true,
				onsubmit: (/** @type {Event} */ event) => {
					event.preventDefault();
					const { min, max } = fields;
					const result = validateAxisRange(min.value, max.value, {
						isDate,
						log,
					});
					if (!result.ok) {
						complain(result);
						return;
					}
					moveTo({ [kind]: { [id]: { min: result.min, max: result.max } } });
					closePopover();
				},
			},
			el(
				"label",
				{ class: "axis-range-field" },
				el("span", null, "Min"),
				fields.min,
			),
			el(
				"label",
				{ class: "axis-range-field" },
				el("span", null, "Max"),
				fields.max,
			),
			error,
			el(
				"div",
				{ class: "axis-range-actions" },
				el(
					"button",
					{
						type: "button",
						class: "axis-range-btn",
						"aria-description": `Keeps the current range (${shortcutHint(SHORTCUTS.closeDialog)})`,
						onclick: closePopover,
					},
					"Cancel",
				),
				el(
					"button",
					{
						class: "axis-range-btn axis-range-btn--primary",
						"aria-description": `Sets ${name} to this range; ${shortcutHint(SHORTCUTS.viewBack)} returns to the previous view`,
					},
					"Apply",
				),
			),
		),
		{ class: `axis-range-popover axis-range-popover--${kind}` },
	);
	fields.min.select();
}

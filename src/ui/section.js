import { ChevronDown, ChevronRight } from "../icons/iconData.js";
import { el } from "./dom.js";
import { icon } from "./icon.js";

/** @import { Child } from "./dom.js" */

/**
 * One foldable part of the sidebar.
 * @param {{ title: string, description: string, open: boolean, onToggle: () => void, action?: Child }} header
 * @param {() => Child} content
 */
export const section = (
	{ title, description, open, onToggle, action },
	content,
) =>
	el(
		"section",
		{ class: "sb-section" },
		el(
			"div",
			{ class: "sb-section-header" },
			el(
				"button",
				{
					type: "button",
					class: "sb-section-toggle",
					"aria-expanded": open,
					"aria-description": description,
					onclick: onToggle,
				},
				el("h2", { class: "sb-section-title" }, title),
				icon(open ? ChevronDown : ChevronRight, 16, {
					color: "var(--text-muted-color)",
				}),
			),
			action,
		),
		open && content(),
	);

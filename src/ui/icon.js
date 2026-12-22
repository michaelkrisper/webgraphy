import { el, svg } from "./dom.js";

/** @import { IconData } from "../icons/iconData.js" */

/**
 * Decorative unless given an accessible name.
 * @param {IconData} data
 * @param {number} size
 * @param {import("./dom.js").Props} [props]
 */
export function icon({ name, nodes }, size, props = {}) {
	return svg(
		"svg",
		{
			width: size,
			height: size,
			viewBox: "0 0 24 24",
			fill: "none",
			stroke: "currentColor",
			"stroke-width": 2,
			"stroke-linecap": "round",
			"stroke-linejoin": "round",
			class: `lucide lucide-${name}`,
			"aria-hidden": "aria-label" in props ? null : "true",
			...props,
		},
		...nodes.map(([tag, attributes]) => svg(tag, attributes)),
	);
}

/**
 * A button that shows only an icon; the title doubles as its name.
 * @param {import("./dom.js").Child} image
 * @param {string} title
 * @param {string} description what pressing it does
 * @param {(event: MouseEvent) => void} onclick
 * @param {import("./dom.js").Props} [props]
 */
export const iconButton = (image, title, description, onclick, props) =>
	el(
		"button",
		{
			type: "button",
			title,
			"aria-label": title,
			"aria-description": description,
			onclick,
			...props,
		},
		image,
	);

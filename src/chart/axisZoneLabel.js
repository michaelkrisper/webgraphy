import { formatShortcutKeys, SHORTCUTS } from "../utils/shortcuts.js";
/** @import { Shortcut } from "../utils/shortcuts.js" */

/** @param {Shortcut} s */
const keyName = (s) => formatShortcutKeys(s)[0];

/**
 * Accessible name of an axis interaction zone: which axis it is.
 * @param {"x" | "y"} kind
 * @param {string} id
 * @param {string} title
 * @returns {string}
 */
export function axisZoneLabel(kind, id, title) {
	const num = id.replace(/^axis-/, "");
	const name = title ? `: ${title}` : "";
	return `${kind.toUpperCase()} axis ${num}${name}`;
}

/**
 * Accessible description of an axis interaction zone: the keys it takes.
 * @param {"x" | "y"} kind
 * @returns {string}
 */
export function axisZoneDescription(kind) {
	const pan = formatShortcutKeys(
		kind === "x" ? SHORTCUTS.axisPanX : SHORTCUTS.axisPanY,
	).join("/");
	const zoom = `${keyName(SHORTCUTS.axisZoomIn)}/${keyName(SHORTCUTS.axisZoomOut)}`;
	return `${pan} pan, ${zoom} zoom, ${keyName(SHORTCUTS.axisAutoScale)} auto-scales, ${keyName(SHORTCUTS.axisRange)} or right-click sets an exact range, ${keyName(SHORTCUTS.axisRename)} renames. Drag or scroll to pan and zoom only this axis`;
}

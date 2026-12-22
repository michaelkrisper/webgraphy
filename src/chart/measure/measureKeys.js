import {
	hasKey,
	isEditableTarget,
	overlayOwnsKeyboard,
	SHORTCUTS,
} from "../../utils/shortcuts.js";

/** @typedef {"clearPins" | "toggleStats"} MeasureKeyAction */

/**
 * Window-level keys of the measurement tools; null when the key is not ours.
 * @param {Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey" | "target" | "defaultPrevented">} e
 * @param {Document} [doc]
 * @returns {MeasureKeyAction | null}
 */
export function measureKeyAction(e, doc = document) {
	if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return null;
	if (isEditableTarget(e.target)) return null;
	const action = hasKey(SHORTCUTS.clearPins, e.key)
		? "clearPins"
		: hasKey(SHORTCUTS.toggleStats, e.key)
			? "toggleStats"
			: null;
	// A dialog or popover owns the keyboard (and Escape) while it is open.
	if (!action || overlayOwnsKeyboard(doc)) return null;
	return action;
}

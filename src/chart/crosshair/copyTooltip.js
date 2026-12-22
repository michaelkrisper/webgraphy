import { notify } from "../../store/notificationStore.js";
import {
	hasKey,
	isEditableTarget,
	overlayOwnsKeyboard,
	SHORTCUTS,
} from "../../utils/shortcuts.js";
/** @import { SnapResult } from "./types.js" */

/**
 * Ctrl+C copies the tooltip only when nothing else claims the keystroke: a
 * focused text control, an open dialog or popover, or a text selection
 * anywhere on the page all keep the browser's own copy.
 * @param {Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey" | "target" | "defaultPrevented">} e
 * @param {Document} [doc]
 * @returns {boolean}
 */
export function shouldCopyTooltip(e, doc = document) {
	if (e.defaultPrevented || !(e.ctrlKey || e.metaKey) || e.altKey) return false;
	if (!hasKey(SHORTCUTS.copyTooltip, e.key)) return false;
	if (isEditableTarget(e.target)) return false;
	if (/** @type {HTMLElement | null} */ (e.target)?.isContentEditable)
		return false;
	if (overlayOwnsKeyboard(doc)) return false;
	const sel = doc.getSelection();
	return !sel || sel.toString() === "";
}

/**
 * @param {SnapResult} snap
 * @returns {string}
 */
export function snapToText(snap) {
	return snap.entries
		.map((g) => {
			const itemsText = g.items
				.map(
					(i) =>
						`${i.label}: ${i.valueLabel ?? i.value.toLocaleString(undefined, { maximumSignificantDigits: 7 })}`,
				)
				.join("\n");
			return `${g.xAxisName}: ${g.xLabel}\n${itemsText}`;
		})
		.join("\n\n");
}

/**
 * @param {SnapResult} snap
 * @returns {Promise<boolean>}
 */
export async function copySnap(snap) {
	try {
		// Missing outside secure contexts; the throw lands in the catch.
		await navigator.clipboard.writeText(snapToText(snap));
		notify({ kind: "success", message: "Tooltip values copied" });
		return true;
	} catch {
		notify({ kind: "error", message: "Could not copy to the clipboard" });
		return false;
	}
}

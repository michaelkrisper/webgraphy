import {
	latestHistoryId,
	undoIfLatest,
	graphStore,
	withHistory,
} from "./graphStore.js";
import { SHORTCUTS, shortcutHint } from "../utils/shortcuts.js";
import { notify } from "./notificationStore.js";

/** Ends the description of every delete button backed by `deleteWithUndo`. */
export const UNDO_HINT = `Undo in the toast or ${shortcutHint(SHORTCUTS.undo)} restores it`;

/**
 * Runs a delete and, if it recorded a history entry, shows "Deleted 'name'"
 * with an Undo button bound to that entry. The toast keeps only the entry id,
 * so it never pins the deleted data in memory.
 * @param {string} name
 * @param {() => void} remove
 * @returns {void}
 */
export function deleteWithUndo(name, remove) {
	const before = latestHistoryId();
	remove();
	notifyUndoable(`Deleted '${name}'`, before);
}

/**
 * Shows `message` with an Undo button bound to the history entry recorded
 * since `before` (a {@link latestHistoryId} taken earlier); no toast when
 * nothing was recorded.
 * @param {string} message
 * @param {number | undefined} before
 * @returns {void}
 */
export function notifyUndoable(message, before) {
	const id = latestHistoryId();
	if (id === undefined || id === before) return;
	notify({
		kind: "info",
		message,
		action: { label: "Undo", onAction: () => undoIfLatest(id) },
	});
}

/**
 * Removes several series as one undoable step behind a single toast.
 * @param {string} name
 * @param {readonly string[]} ids
 * @returns {void}
 */
export function removeSeriesWithUndo(name, ids) {
	deleteWithUndo(name, () =>
		withHistory(`delete series '${name}'`, () => {
			const { removeSeries } = graphStore.getState();
			for (const id of ids) removeSeries(id);
		}),
	);
}

/**
 * Saving and opening session files (sessionFormat.js). Loaded lazily: only
 * the menu actions and `.webgraphy` imports pull it in.
 */
import {
	latestHistoryId,
	undoIfLatest,
	graphStore,
} from "../store/graphStore.js";
import { notify } from "../store/notificationStore.js";
import { askConfirm } from "../ui/dialog.js";
import { chooseSaveTarget, WORKSPACE_PICKER_ID } from "../utils/fileAccess.js";
/** @import { FileTypeFilter } from "../utils/fileAccess.js" */
import { SESSION_EXTENSION } from "../utils/importFile.js";
import { logger } from "../utils/logger.js";
import { SHORTCUTS, shortcutHint } from "../utils/shortcuts.js";
import { decodeSession, encodeSession } from "./sessionFormat.js";
/** @import { SessionContent } from "./sessionFormat.js" */

/**
 * @param {number} n
 * @param {string} one
 * @param {string} many
 */
const count = (n, one, many) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

/** @param {Pick<SessionContent, "datasets" | "series">} content */
function summarize(content) {
	return `${count(content.datasets.length, "dataset", "datasets")}, ${count(content.series.length, "series", "series")}`;
}

/** @param {unknown} err */
const errorMessage = (err) =>
	err instanceof Error ? err.message : String(err);

/** @type {FileTypeFilter} */
export const SESSION_FILE_TYPE = {
	description: "WebGraphy session",
	accept: { "application/x-webgraphy": [`.${SESSION_EXTENSION}`] },
};

/** @returns {string} */
export function sessionFileName(now = new Date()) {
	/** @param {number} n */
	const pad = (n) => String(n).padStart(2, "0");
	const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
	return `webgraphy-${stamp}.${SESSION_EXTENSION}`;
}

/**
 * "Save session…" / Ctrl+S: saves the workspace as a `.webgraphy` file where
 * the user picks, or as a download. Cancelling the picker is silent.
 * @returns {Promise<void>}
 */
export async function saveSession() {
	const s = graphStore.getState();
	if (s.datasets.length === 0) {
		notify({
			kind: "info",
			message: "Nothing to save — import some data first.",
		});
		return;
	}
	try {
		// Asked before encoding, which can outlast the click's user activation.
		const target = await chooseSaveTarget(
			sessionFileName(),
			SESSION_FILE_TYPE,
			WORKSPACE_PICKER_ID,
		);
		if (!target) return;
		const bytes = await encodeSession(s);
		await target.write(
			new Blob([/** @type {Uint8Array<ArrayBuffer>} */ (bytes)], {
				type: "application/octet-stream",
			}),
		);
		notify({
			kind: "success",
			message: `Saved session "${target.name}" (${summarize(s)})`,
		});
	} catch (err) {
		logger.error("Failed to save session", { error: err });
		notify({
			kind: "error",
			message: `Could not save the session: ${errorMessage(err)}`,
		});
	}
}

/**
 * Opens a `.webgraphy` file: validates it, asks before replacing a non-empty
 * workspace, and swaps it in as one undoable step. Resolves whether it loaded.
 * @param {File} file
 * @returns {Promise<boolean>}
 */
export async function openSession(file) {
	/** @type {SessionContent} */
	let content;
	try {
		content = await decodeSession(await file.arrayBuffer());
	} catch (err) {
		notify({
			kind: "error",
			message: `Could not open session "${file.name}": ${errorMessage(err)}`,
		});
		return false;
	}
	const current = graphStore.getState();
	if (
		(current.datasets.length > 0 || current.series.length > 0) &&
		!(await askConfirm({
			title: "Open session?",
			message: `Opening "${file.name}" (${summarize(content)}) replaces all current datasets, series and axes. You can undo this with ${shortcutHint(SHORTCUTS.undo)}.`,
			confirmLabel: "Replace workspace",
			confirmDescription:
				"Replaces all datasets, series and axes with the session's",
		}))
	) {
		return false;
	}
	const before = latestHistoryId();
	graphStore.getState().replaceWorkspace(content, `open session '${file.name}'`);
	const id = latestHistoryId();
	notify({
		kind: "success",
		message: `Opened session "${file.name}" (${summarize(content)})`,
		...(id !== undefined &&
			id !== before && {
				action: { label: "Undo", onAction: () => undoIfLatest(id) },
			}),
	});
	return true;
}

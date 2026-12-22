/**
 * Saving and opening files the way a desktop app does: the File System Access
 * pickers (Chromium) where they exist, else a download or a file input.
 *
 * The pickers need the click's user activation, so callers choose the target
 * first and only then build the content: rendering or encoding can take longer
 * than the activation lasts.
 */
import { IMPORT_ACCEPT } from "./importFile.js";
import { logger } from "./logger.js";

/**
 * One entry of a picker's type list: MIME type → extensions.
 * @typedef {object} FileTypeFilter
 * @property {string} description
 * @property {Record<string, string[]>} accept
 */

// Chromium only; not in lib.dom.
/**
 * @typedef {object} PickerWindow
 * @property {(options: { suggestedName?: string; types?: FileTypeFilter[]; id?: string }) => Promise<FileSystemFileHandle>} [showSaveFilePicker]
 * @property {(options: { types?: FileTypeFilter[]; multiple?: boolean; id?: string }) => Promise<FileSystemFileHandle[]>} [showOpenFilePicker]
 */

/** Picker ids: the browser remembers a last-used folder per id. */
export const WORKSPACE_PICKER_ID = "webgraphy-files";
export const EXPORT_PICKER_ID = "webgraphy-export";

/**
 * Everything the import queue opens (`IMPORT_ACCEPT`), sessions included.
 * @type {FileTypeFilter}
 */
export const IMPORT_FILE_TYPE = {
	description: "Data files and WebGraphy sessions",
	accept: {
		"text/csv": [".csv"],
		"text/tab-separated-values": [".tsv"],
		"text/plain": [".txt", ".dat"],
		"application/json": [".json"],
		"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": [
			".xlsx",
		],
		"application/vnd.oasis.opendocument.spreadsheet": [".ods"],
		"application/x-webgraphy": [".webgraphy"],
	},
};

/**
 * The pickers throw a SecurityError in cross-origin frames; any frame takes
 * the fallback rather than relying on how the embedder set its permissions.
 * @returns {PickerWindow}
 */
function pickers() {
	return window.self === window.top ? /** @type {PickerWindow} */ (window) : {};
}

/** @param {unknown} err */
const isAbort = (err) =>
	/** @type {{ name?: unknown } | null} */ (err)?.name === "AbortError";

/**
 * Triggers a browser download of `blob`.
 * @param {Blob} blob
 * @param {string} fileName
 * @returns {void}
 */
export function downloadBlob(blob, fileName) {
	const url = URL.createObjectURL(blob);
	const a = document.createElement("a");
	a.href = url;
	a.download = fileName;
	document.body.appendChild(a);
	a.click();
	a.remove();
	// The download manager resolves the URL asynchronously after the click;
	// revoking right away can cancel it.
	setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * @typedef {object} SaveTarget
 * @property {string} name The file name: the user's choice in the picker, else the suggested one.
 * @property {(blob: Blob) => Promise<void>} write
 */

/**
 * A target that downloads under `fileName`, without asking.
 * @param {string} fileName
 * @returns {SaveTarget}
 */
export function downloadTarget(fileName) {
	return {
		name: fileName,
		write: async (blob) => downloadBlob(blob, fileName),
	};
}

/**
 * @param {FileSystemFileHandle} handle
 * @param {Blob} blob
 * @returns {Promise<void>}
 */
async function writeHandle(handle, blob) {
	const writable = await handle.createWritable();
	try {
		await writable.write(blob);
		await writable.close();
	} catch (err) {
		await writable.abort().catch(() => {});
		throw err;
	}
}

/**
 * Asks where to save through the save picker, or falls back to a download
 * where there is none. Resolves `null` when the user cancels the picker.
 * @param {string} suggestedName
 * @param {FileTypeFilter} type
 * @param {string} [id]
 * @returns {Promise<SaveTarget | null>}
 */
export async function chooseSaveTarget(
	suggestedName,
	type,
	id = EXPORT_PICKER_ID,
) {
	const { showSaveFilePicker } = pickers();
	if (showSaveFilePicker) {
		try {
			const handle = await showSaveFilePicker.call(window, {
				suggestedName,
				types: [type],
				id,
			});
			return { name: handle.name, write: (blob) => writeHandle(handle, blob) };
		} catch (err) {
			if (isAbort(err)) return null;
			// E.g. a SecurityError once the click's activation has lapsed.
			logger.warn("Save picker failed; downloading instead", err);
		}
	}
	return downloadTarget(suggestedName);
}

/**
 * @param {string} accept
 * @returns {Promise<File[] | null>}
 */
function chooseWithInput(accept) {
	return new Promise((resolve) => {
		const input = document.createElement("input");
		input.type = "file";
		input.accept = accept;
		input.multiple = true;
		input.style.display = "none";
		/** @param {File[] | null} files */
		const done = (files) => {
			input.remove();
			resolve(files);
		};
		input.addEventListener("change", () =>
			done(input.files?.length ? Array.from(input.files) : null),
		);
		input.addEventListener("cancel", () => done(null));
		document.body.appendChild(input);
		input.click();
	});
}

/**
 * Asks for data or session files through the open picker, or a file input
 * where there is none. Resolves `null` when the user cancels.
 * @returns {Promise<File[] | null>}
 */
export async function chooseImportFiles() {
	const { showOpenFilePicker } = pickers();
	if (!showOpenFilePicker) return chooseWithInput(IMPORT_ACCEPT);
	/** @type {FileSystemFileHandle[]} */
	let handles;
	try {
		handles = await showOpenFilePicker.call(window, {
			types: [IMPORT_FILE_TYPE],
			multiple: true,
			id: WORKSPACE_PICKER_ID,
		});
	} catch (err) {
		if (isAbort(err)) return null;
		logger.warn("Open picker failed; using a file input instead", err);
		return chooseWithInput(IMPORT_ACCEPT);
	}
	return Promise.all(handles.map((h) => h.getFile()));
}

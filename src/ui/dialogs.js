// Dialogs that need nothing but to be opened. Their code loads on first use.

import { once } from "./once.js";

export const openHelp = once(async () =>
	(await import("./help.js")).openHelp(),
);
export const openLicense = once(async () =>
	(await import("./license.js")).openLicense(),
);
export const openShortcuts = once(async () =>
	(await import("./shortcutsDialog.js")).openShortcuts(),
);
export const openDataTable = once(async () =>
	(await import("./dataTable.js")).openDataTable(),
);

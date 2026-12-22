// How much browser storage the data takes and whether it is safe there.

import { onStorageChange, persistence } from "../services/persistence.js";
import { el } from "./dom.js";
import { view } from "./view.js";

/** @import { StorageInfo } from "../services/persistence.js" */

/** Writes come in bursts, and an estimate is not free. */
const SETTLE_MS = 1000;
const UNITS = ["B", "KB", "MB", "GB", "TB"];

/** @param {number} bytes */
function formatBytes(bytes) {
	let value = bytes;
	let unit = 0;
	while (value >= 1024 && unit < UNITS.length - 1) {
		value /= 1024;
		unit++;
	}
	return `${unit === 0 ? value : value.toFixed(1)} ${UNITS[unit]}`;
}

/** @param {StorageInfo} info */
const describe = ({ usage, quota, persisted }) => [
	el(
		"span",
		null,
		`${formatBytes(usage)} used of ${formatBytes(quota)}`,
		quota > 0 && ` (${((usage / quota) * 100).toFixed(1)}%)`,
	),
	el(
		"span",
		null,
		persisted
			? "Persistent: data is protected from eviction."
			: "Not persistent: the browser may clear data when space runs low.",
	),
];

let shown = false;
/** Null where the browser does not tell. @type {StorageInfo | null | undefined} */
let info;

const { node, refresh } = view(() =>
	el(
		"div",
		{ class: "sb-storage-readout", hidden: !shown },
		el("strong", null, "Browser storage"),
		info === undefined && el("span", null, "Checking…"),
		info === null && el("span", null, "Usage is not available in this browser."),
		info && describe(info),
		!persistence.isEnabled() &&
			el("span", null, "Saving is off for this session."),
	),
);

async function measure() {
	if (!shown) return;
	info = await persistence.getStorageInfo();
	refresh();
}

/** @type {ReturnType<typeof setTimeout> | undefined} */
let timer;
onStorageChange(() => {
	clearTimeout(timer);
	timer = setTimeout(measure, SETTLE_MS);
});

export const storageReadout = node;
export const storageShown = () => shown;
export function toggleStorageReadout() {
	shown = !shown;
	refresh();
	void measure();
}

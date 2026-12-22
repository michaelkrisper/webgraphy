import { el } from "./dom.js";
import "./popover.css";

/** @import { Child } from "./dom.js" */

/** For every control that opens a popover; it keeps `aria-expanded` up to
 * date itself. */
export const OPENS_POPOVER = {
	"aria-haspopup": "dialog",
	"aria-expanded": false,
};

/** @type {{ source: HTMLElement, node: HTMLElement } | null} */
let open = null;
// Pressing the trigger of an open popover already closes it; the click that
// follows must not open it again.
let closedByPress = false;
addEventListener(
	"pointerdown",
	(event) => {
		closedByPress = !!open?.source.contains(/** @type {Node} */ (event.target));
	},
	true,
);
addEventListener(
	"keydown",
	() => {
		closedByPress = false;
	},
	true,
);

/**
 * Only controls that say they open something have a state to keep.
 * @param {HTMLElement} source
 * @param {boolean} expanded
 */
function setExpanded(source, expanded) {
	if (source.hasAttribute("aria-expanded"))
		source.setAttribute("aria-expanded", `${expanded}`);
}

/**
 * Opens (or closes, if it is open) a popover at the element that triggers it.
 * The browser places it, closes it on Escape or a press elsewhere, and hands
 * the focus back.
 * @param {HTMLElement} source
 * @param {string} label
 * @param {Child} content
 * @param {{ class?: string, onClose?: () => void }} [options]
 */
export function togglePopover(source, label, content, options = {}) {
	if (closedByPress) {
		closedByPress = false;
		return;
	}
	if (open?.source === source) {
		open.node.hidePopover();
		return;
	}
	const node = el(
		"div",
		{
			popover: "auto",
			role: "dialog",
			class: `popover ${options.class ?? ""}`,
			"aria-label": label,
			ontoggle: (/** @type {ToggleEvent} */ event) => {
				if (event.newState === "open") return;
				if (open?.node === node) open = null;
				setExpanded(source, false);
				node.remove();
				options.onClose?.();
			},
		},
		content,
	);
	// Inside an open dialog the rest of the page is inert.
	(source.closest("dialog") ?? document.body).append(node);
	node.showPopover({ source });
	open = { source, node };
	setExpanded(source, true);
	const first = /** @type {HTMLElement | null} */ (
		node.querySelector("[autofocus], button:enabled, input:enabled")
	);
	first?.focus();
}

export const closePopover = () => open?.node.hidePopover();

// What it belongs to can go away under it, for instance by an undo.
new MutationObserver(() => {
	if (open && !open.source.isConnected) closePopover();
}).observe(document, { childList: true, subtree: true });

/**
 * @typedef {object} MenuItem
 * @property {Child} icon
 * @property {string} label
 * @property {string} description what choosing it does
 * @property {() => void} run
 * @property {Child} [trailing]
 * @property {boolean} [active] the current choice; absent for plain actions
 * @property {boolean} [disabled]
 * @property {string} [title]
 */

/**
 * @param {Event} event of the control that opens the menu
 * @param {string} label
 * @param {readonly MenuItem[]} items
 */
export function toggleMenu(event, label, items) {
	togglePopover(
		/** @type {HTMLElement} */ (event.currentTarget),
		label,
		items.map((item) =>
			el(
				"button",
				{
					type: "button",
					class: "menu-item",
					disabled: item.disabled,
					title: item.title,
					"aria-pressed": item.active,
					"aria-description": item.description,
					onclick: () => {
						closePopover();
						item.run();
					},
				},
				el("span", { class: "menu-icon" }, item.icon),
				el("span", { class: "menu-label" }, item.label),
				item.trailing,
			),
		),
	);
}

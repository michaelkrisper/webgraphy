import { X } from "../icons/iconData.js";
import { SHORTCUTS, shortcutHint } from "../utils/shortcuts.js";
import { el } from "./dom.js";
import { icon } from "./icon.js";
import { toaster } from "./toaster.js";
import { view } from "./view.js";
import "./dialog.css";

/** @import { Child } from "./dom.js" */

const closeHint = shortcutHint(SHORTCUTS.closeDialog);

/**
 * @typedef {object} DialogContent
 * @property {string} title
 * @property {Child} body
 * @property {Child} [footer] action buttons, the primary one last
 * @property {Child} [headerActions]
 * @property {string} [class] added to the dialog, for its size
 * @property {boolean} [busy] work is in flight: the dialog cannot be closed
 * @property {"alertdialog"} [role] for questions that interrupt
 * @property {string} [description] read out along with the title
 */

/** Open dialogs, the top one last. @type {HTMLDialogElement[]} */
const stack = [];

/** The page behind a modal dialog is inert: toasts have to be shown in it. */
function placeToaster() {
	(stack.at(-1) ?? document.body).append(toaster);
}

/**
 * Opens a modal dialog. The browser's `<dialog>` keeps the focus inside, closes
 * on Escape and hands the focus back; `autofocus` in the body picks the first
 * focus. `content` is asked again on every `refresh()`.
 * @param {() => DialogContent} content
 * @param {() => void} [onClose] called once, however the dialog closes
 */
export function openDialog(content, onClose) {
	/** @type {HTMLDialogElement | undefined} */
	let self;
	const { node, refresh } = view(() => {
		const c = content();
		return el(
			"dialog",
			{
				class: `dialog ${c.class ?? ""}`,
				tabindex: -1,
				role: c.role,
				closedby: c.busy ? "none" : "closerequest",
				"aria-label": c.title,
				"aria-description": c.description,
			},
			el(
				"header",
				{ class: "dialog-header" },
				el("h2", null, c.title),
				c.headerActions,
			),
			el("div", { class: "dialog-body" }, c.body),
			c.footer && el("footer", { class: "dialog-footer" }, c.footer),
			// Last, so that opening focuses the first control of the body.
			el(
				"button",
				{
					type: "button",
					class: "dialog-close",
					disabled: c.busy,
					"aria-label": `Close ${c.title}`,
					"aria-description": `Closes this dialog (${closeHint})`,
					title: `Close (${closeHint})`,
					onclick: () => node.close(),
				},
				icon(X, 18),
			),
			self && stack.at(-1) === self && toaster,
		);
	});
	self = node;
	node.addEventListener("close", () => {
		stack.splice(stack.indexOf(node), 1);
		placeToaster();
		node.remove();
		onClose?.();
	});
	document.body.append(node);
	node.showModal();
	// With nothing else to operate the focus stays off the close button, where
	// Enter would close the dialog right away.
	if (document.activeElement?.matches(".dialog-close")) node.focus();
	stack.push(node);
	placeToaster();
	return { node, refresh, close: () => node.close() };
}

/**
 * Asks a yes/no question. Cancel comes first and so receives the focus: Enter
 * on a stray keypress does nothing destructive.
 * @param {object} question
 * @param {string} question.title
 * @param {string} question.message
 * @param {string} question.confirmLabel
 * @param {string} question.confirmDescription what confirming does
 * @returns {Promise<boolean>}
 */
export function askConfirm(question) {
	return new Promise((resolve) => {
		let confirmed = false;
		const dialog = openDialog(
			() => ({
				title: question.title,
				role: "alertdialog",
				description: question.message,
				class: "dialog--question",
				body: el("p", null, question.message),
				footer: [
					button("Cancel", "Closes the question and changes nothing", () =>
						dialog.close(),
					),
					primaryButton(question.confirmLabel, question.confirmDescription, () => {
						confirmed = true;
						dialog.close();
					}),
				],
			}),
			() => resolve(confirmed),
		);
	});
}

/**
 * @param {Child} label
 * @param {string} description
 * @param {(() => void) | undefined} onclick
 * @param {import("./dom.js").Props} [props]
 */
export const button = (label, description, onclick, props) =>
	el(
		"button",
		{
			type: "button",
			class: "dialog-btn",
			"aria-description": description,
			onclick,
			...props,
		},
		label,
	);

/** @type {typeof button} */
export const primaryButton = (label, description, onclick, props) =>
	button(label, description, onclick, {
		class: "dialog-btn dialog-btn--primary",
		...props,
	});

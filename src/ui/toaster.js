// The stack of messages in the bottom right corner; `notify` fills it.

import { X } from "../icons/iconData.js";
import { notificationStore } from "../store/notificationStore.js";
import { el, own } from "./dom.js";
import { icon } from "./icon.js";
import { view, watch } from "./view.js";

/** @import { Notification } from "../store/notificationStore.js" */

const { dismiss, pause, resume } = notificationStore.getState();

/** @param {Notification} n */
const toast = (n) =>
	el(
		"div",
		{
			key: n.id,
			class: `toast toast--${n.kind}`,
			role: n.kind === "error" ? "alert" : "status",
			onmouseenter: () => pause(n.id),
			onmouseleave: () => resume(n.id),
			onfocusin: () => pause(n.id),
			onfocusout: () => resume(n.id),
			onkeydown: (/** @type {KeyboardEvent} */ event) => {
				if (event.key !== "Escape") return;
				// Meant for the toast, not for a dialog it is shown in.
				event.preventDefault();
				event.stopPropagation();
				dismiss(n.id);
			},
		},
		el("span", null, n.message),
		n.action &&
			el(
				"button",
				{
					type: "button",
					class: "toast-action",
					"aria-description": n.message,
					onclick: () => {
						n.action?.onAction();
						dismiss(n.id);
					},
				},
				n.action.label,
			),
		el(
			"button",
			{
				type: "button",
				class: "toast-close",
				"aria-label": "Dismiss notification",
				"aria-description": n.message,
				onclick: () => dismiss(n.id),
			},
			icon(X, 14),
		),
	);

const { node, refresh } = view(() =>
	el(
		"section",
		{ class: "toaster", "aria-label": "Notifications" },
		notificationStore.getState().notifications.map(toast),
	),
);
watch(notificationStore, (s) => [s.notifications], refresh);

/** Belongs in the page from the start, so that screen readers know it. */
export const toaster = own(node);

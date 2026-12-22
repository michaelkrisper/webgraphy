// Stands in for the app when it cannot show the saved workspace. As that
// would happen again after a reload, it offers to delete what is saved.

import { persistence } from "../services/persistence.js";
import { el } from "./dom.js";
import { view } from "./view.js";

/** @typedef {"idle" | "confirm" | "working" | "blocked" | "failed"} Step */

/** @param {unknown} error */
export function showErrorPage(error) {
	/** @type {Step} */
	let step = "idle";
	/** @param {Step} next */
	const go = (next) => {
		step = next;
		page.refresh();
	};

	async function deleteAll() {
		go("working");
		try {
			await persistence.resetAll(() => go("blocked"));
		} catch {
			go("failed");
			return;
		}
		location.reload();
	}

	/**
	 * @param {string} label
	 * @param {string} description
	 * @param {() => void} onclick
	 * @param {import("./dom.js").Props} [props]
	 */
	const button = (label, description, onclick, props) =>
		el(
			"button",
			{ type: "button", "aria-description": description, onclick, ...props },
			label,
		);

	const choice = () =>
		el(
			"div",
			{ key: "choice", class: "error-page-actions" },
			button(
				"Reload",
				"Restarts WebGraphy; your saved data stays",
				() => location.reload(),
				{ class: "error-page-primary" },
			),
			button(
				"Reset workspace…",
				"Asks before deleting everything WebGraphy stored in this browser",
				() => {
					go("confirm");
					queueMicrotask(() => page.node.querySelector("button")?.focus());
				},
			),
		);

	const question = () =>
		el(
			"section",
			{
				key: "question",
				role: "alertdialog",
				"aria-labelledby": "reset-title",
				"aria-describedby": "reset-warning",
			},
			el("h2", { id: "reset-title" }, "Reset workspace?"),
			el(
				"p",
				{ id: "reset-warning" },
				"This deletes all datasets, series and settings WebGraphy has stored in this browser. It cannot be undone.",
			),
			el(
				"p",
				null,
				"If the app still works after a plain Reload, save a session first (Save session… in the export menu) so you can restore your data afterwards.",
			),
			step === "blocked" &&
				el(
					"p",
					{ role: "status" },
					"Waiting for WebGraphy in other tabs — close or reload them to finish the reset. The deletion cannot be stopped any more; this page reloads once it is done.",
				),
			step === "failed" &&
				el(
					"p",
					{ role: "alert" },
					"The browser data could not be deleted. Try clearing this site's data in the browser settings.",
				),
			el(
				"div",
				{ class: "error-page-actions" },
				// Works while blocked: other tabs may never let go.
				button(
					"Cancel",
					step === "blocked"
						? "Goes back without waiting; the deletion still finishes once the other tabs are closed"
						: "Keeps the stored data and goes back",
					() => go("idle"),
					{ disabled: step === "working" },
				),
				button(
					"Delete all data and reload",
					"Deletes everything WebGraphy stored in this browser, then reloads. Cannot be undone",
					deleteAll,
					{
						class: "error-page-danger",
						disabled: step === "working" || step === "blocked",
					},
				),
			),
		);

	const page = view(() =>
		el(
			"div",
			{ class: "error-page" },
			el("h1", null, "Application Error"),
			el(
				"p",
				null,
				error instanceof Error ? error.message : "An unexpected error occurred",
			),
			error instanceof Error && el("pre", null, error.stack),
			step === "idle" ? choice() : question(),
		),
	);
	document.body.replaceChildren(page.node);
}

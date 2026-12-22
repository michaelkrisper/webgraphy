import { createStore } from "./createStore.js";

/** @typedef {"info" | "success" | "error"} NotificationKind */

/**
 * @typedef {object} NotificationAction
 * @property {string} label
 * @property {() => void} onAction
 */

/**
 * @typedef {object} NotifyOptions
 * @property {NotificationKind} kind
 * @property {string} message
 * @property {NotificationAction} [action]
 * @property {number} [durationMs] Auto-dismiss delay in ms; `0` or `Infinity` keeps the toast until dismissed.
 */

/**
 * @typedef {object} Notification
 * @property {string} id
 * @property {NotificationKind} kind
 * @property {string} message
 * @property {NotificationAction} [action]
 * @property {number} durationMs
 */

/**
 * @typedef {object} NotificationState
 * @property {Notification[]} notifications
 * @property {(options: NotifyOptions) => string} notify
 * @property {(id: string) => void} dismiss
 * @property {(id: string) => void} pause Holds the auto-dismiss timer while the toast is hovered or focused.
 * @property {(id: string) => void} resume Restarts the full auto-dismiss delay after `pause`.
 */

export const DEFAULT_DURATION_MS = 5000;
/** Oldest toasts are dropped beyond this so a burst of failures cannot fill the screen. */
export const MAX_NOTIFICATIONS = 5;

// Timers live outside the store: they are not state anyone renders from.
/** @type {Map<string, ReturnType<typeof setTimeout>>} */
const timers = new Map();
let nextId = 0;

/** @param {string} id */
function clearTimer(id) {
	const t = timers.get(id);
	if (t !== undefined) {
		clearTimeout(t);
		timers.delete(id);
	}
}

/**
 * @param {string} id
 * @param {number} durationMs
 */
function schedule(id, durationMs) {
	clearTimer(id);
	if (durationMs > 0 && Number.isFinite(durationMs)) {
		timers.set(
			id,
			setTimeout(() => notificationStore.getState().dismiss(id), durationMs),
		);
	}
}

/** @type {import("./createStore.js").Store<NotificationState>} */
export const notificationStore = createStore((set, get) => ({
	notifications: [],

	notify: ({ kind, message, action, durationMs }) => {
		const duration =
			durationMs ?? (kind === "error" ? Infinity : DEFAULT_DURATION_MS);
		const list = get().notifications;
		const last = list[list.length - 1];
		// Repeating the newest toast just refreshes it (and its callback), so a
		// failing save retried every few hundred ms shows one toast, not a stack.
		if (
			last &&
			last.kind === kind &&
			last.message === message &&
			last.action?.label === action?.label
		) {
			const refreshed = { ...last, action, durationMs: duration };
			set({ notifications: [...list.slice(0, -1), refreshed] });
			schedule(last.id, duration);
			return last.id;
		}

		const id = `toast-${++nextId}`;
		const next = [...list, { id, kind, message, action, durationMs: duration }];
		const dropped = next.slice(0, Math.max(0, next.length - MAX_NOTIFICATIONS));
		for (const n of dropped) clearTimer(n.id);
		set({ notifications: next.slice(dropped.length) });
		schedule(id, duration);
		return id;
	},

	dismiss: (id) => {
		clearTimer(id);
		const list = get().notifications;
		if (list.some((n) => n.id === id)) {
			set({ notifications: list.filter((n) => n.id !== id) });
		}
	},

	pause: (id) => clearTimer(id),

	resume: (id) => {
		const n = get().notifications.find((x) => x.id === id);
		if (n) schedule(id, n.durationMs);
	},
}));

/**
 * Shows a toast. Plain function, safe to call from services, workers' clients
 * and store actions.
 *
 * - `kind`: `"info" | "success" | "error"`. Errors persist until dismissed;
 *   info/success auto-dismiss after {@link DEFAULT_DURATION_MS}.
 * - `durationMs`: override the auto-dismiss delay; `0`/`Infinity` persists.
 * - `action`: optional `{ label, onAction }` button (e.g. "Undo", "Reload");
 *   clicking it runs `onAction` and dismisses the toast.
 * - Calling again with the same kind, message and action label as the newest
 *   toast refreshes that toast instead of stacking a duplicate.
 *
 * @returns {string} the toast id, for a later {@link dismissNotification}.
 * @example
 * notify({ kind: "error", message: "Could not save: storage is full" });
 * notify({ kind: "info", message: "Series deleted", action: { label: "Undo", onAction: restore } });
 * @param {NotifyOptions} options
 */
export function notify(options) {
	return notificationStore.getState().notify(options);
}

/**
 * Removes a toast by the id `notify` returned. No-op if already gone.
 * @param {string} id
 * @returns {void}
 */
export function dismissNotification(id) {
	notificationStore.getState().dismiss(id);
}

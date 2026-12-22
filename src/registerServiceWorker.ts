import { flushPendingSaves } from "./store/useGraphStore";
import { notify } from "./store/useNotificationStore";
import { logger } from "./utils/logger";

/** The app lives in one long-lived tab, so poll for deploys instead of waiting for a navigation. */
export const UPDATE_CHECK_INTERVAL_MS = 60 * 60 * 1000;

/**
 * Registers the service worker (sw/sw.js). A new deploy waits until the user
 * chooses to reload, so it can never interrupt an import or a dialog.
 */
export async function registerServiceWorker(): Promise<void> {
	const container = navigator.serviceWorker;
	// Absent on insecure origins; the dev server has no service worker.
	if (!container || !import.meta.env.PROD) return;
	let registration: ServiceWorkerRegistration;
	try {
		registration = await container.register("./sw.js");
	} catch (error) {
		logger.warn("Service worker not registered", { error });
		return;
	}

	const seen = new WeakSet<ServiceWorker>();
	const watch = () => {
		const worker = registration.installing;
		if (!worker || seen.has(worker)) return;
		seen.add(worker);
		// Without an active one this is the first install, not an update.
		const isUpdate = registration.active !== null;
		worker.addEventListener("statechange", () => {
			if (worker.state !== "installed") return;
			if (isUpdate) offerReload(registration);
			else notify({ kind: "success", message: "Ready to work offline" });
		});
	};
	if (registration.waiting) offerReload(registration);
	watch();
	registration.addEventListener("updatefound", watch);

	setInterval(() => {
		if (registration.installing || !navigator.onLine) return;
		registration.update().catch(() => {});
	}, UPDATE_CHECK_INTERVAL_MS);
}

let reloadOffered = false;

function offerReload(registration: ServiceWorkerRegistration): void {
	if (!reloadOffered) {
		reloadOffered = true;
		// Also when another tab switched to the new version: the files this
		// one would still load are gone from the cache then.
		navigator.serviceWorker.addEventListener("controllerchange", () =>
			location.reload(),
		);
	}
	notify({
		kind: "info",
		message: "A new version is available",
		durationMs: Infinity,
		action: {
			label: "Reload",
			onAction: () => {
				void flushPendingSaves()
					.catch(() => {})
					.then(() => {
						if (registration.waiting)
							registration.waiting.postMessage({ type: "SKIP_WAITING" });
						else location.reload();
					});
			},
		},
	});
}

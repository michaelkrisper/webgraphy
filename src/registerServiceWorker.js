import { flushPendingSaves } from "./store/graphStore.js";
import { notify } from "./store/notificationStore.js";
import { logger } from "./utils/logger.js";
import { APP_VERSION } from "./version.js";

/** The app lives in one long-lived tab, so poll for deploys instead of waiting for a navigation. */
export const UPDATE_CHECK_INTERVAL_MS = 60 * 60 * 1000;

/**
 * Registers the service worker (sw/sw.js). A new deploy waits until the user
 * chooses to reload, so it can never interrupt an import or a dialog.
 * @returns {Promise<void>}
 */
export async function registerServiceWorker() {
	const container = navigator.serviceWorker;
	// Absent on insecure origins; the sources come without a service worker.
	if (!container || APP_VERSION === "dev") return;
	/** @type {ServiceWorkerRegistration} */
	let registration;
	try {
		registration = await container.register("./sw.js");
	} catch (error) {
		logger.warn("Service worker not registered", { error });
		return;
	}

	/** @type {WeakSet<ServiceWorker>} */
	const seen = new WeakSet();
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

/**
 * @param {ServiceWorkerRegistration} registration
 * @returns {void}
 */
function offerReload(registration) {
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

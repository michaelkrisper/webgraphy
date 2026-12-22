import { graphStore } from "../../store/graphStore.js";
import { logger } from "../../utils/logger.js";
/** @import { ModelContext } from "./detect.js" */
import { createTools } from "./tools.js";

let started = false;

/**
 * Registers the tools once the store has loaded (tools answering from the
 * pre-load placeholder state would mislead the agent) and unregisters them
 * on pagehide, again on a back/forward-cache restore. Idempotent; returns a
 * disposer that undoes all of it.
 * @param {ModelContext} mc
 * @returns {() => void}
 */
export function registerWebMcpTools(mc) {
	if (started) return () => {};
	started = true;
	/** @type {AbortController | null} */
	let controller = null;

	const register = () => {
		if (controller) return;
		const ctrl = new AbortController();
		controller = ctrl;
		const registrations = createTools().map(async (tool) =>
			mc.registerTool(tool, { signal: ctrl.signal }),
		);
		// A partial tool set would leave workflows half callable: roll back.
		Promise.all(registrations).catch((/** @type {unknown} */ error) => {
			logger.warn("WebMCP tool registration failed", error);
			if (controller === ctrl) unregister();
		});
	};
	const unregister = () => {
		controller?.abort();
		controller = null;
	};
	/** @param {PageTransitionEvent} e */
	const onPageShow = (e) => {
		if (e.persisted) register();
	};
	const start = () => {
		register();
		window.addEventListener("pagehide", unregister);
		window.addEventListener("pageshow", onPageShow);
	};

	let unsubscribe = () => {};
	if (graphStore.getState().isLoaded) start();
	else
		unsubscribe = graphStore.subscribe((s) => {
			if (!s.isLoaded) return;
			unsubscribe();
			start();
		});

	return () => {
		unsubscribe();
		unregister();
		window.removeEventListener("pagehide", unregister);
		window.removeEventListener("pageshow", onPageShow);
		started = false;
	};
}

import { graphStore } from "../../store/graphStore.js";
import { logger } from "../../utils/logger.js";
/** @import { ModelContext } from "./detect.js" */
import { createTools } from "./tools.js";

/**
 * Registers the tools once the store has loaded (tools answering from the
 * pre-load placeholder state would mislead the agent) and unregisters them
 * on pagehide, again on a back/forward-cache restore.
 * @param {ModelContext} mc
 * @returns {void}
 */
export function registerWebMcpTools(mc) {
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
	const start = () => {
		register();
		window.addEventListener("pagehide", unregister);
		window.addEventListener("pageshow", (event) => {
			if (event.persisted) register();
		});
	};

	if (graphStore.getState().isLoaded) {
		start();
		return;
	}
	const unsubscribe = graphStore.subscribe((s) => {
		if (!s.isLoaded) return;
		unsubscribe();
		start();
	});
}

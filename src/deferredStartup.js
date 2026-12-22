// Startup work that first paint does not wait for. main.js imports this
// lazily so the service-worker glue and the WebMCP feature check
// stay out of the entry chunk.
import { registerServiceWorker } from "./registerServiceWorker.js";
import { startWebMcp } from "./services/webmcp/detect.js";

/** @returns {void} */
export function runDeferredStartup() {
	registerServiceWorker();
	startWebMcp();
}

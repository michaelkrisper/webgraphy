// Central logging shim. Replaces scattered raw `console.error` calls so error
// output has a single choke point — level gating, silencing, or routing to
// telemetry can be added here without touching call sites. Dependency-free on
// purpose: safe to import from the framework-free WebGL renderer and workers.
export const logger = {
	/**
	 * @param {string} message
	 * @param {...unknown} detail
	 * @returns {void}
	 */
	error(message, ...detail) {
		console.error(message, ...detail);
	},
	/**
	 * @param {string} message
	 * @param {...unknown} detail
	 * @returns {void}
	 */
	warn(message, ...detail) {
		console.warn(message, ...detail);
	},
};

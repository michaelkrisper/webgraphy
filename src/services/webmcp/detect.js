// WebMCP (https://webmachinelearning.github.io/webmcp/) feature check. This
// is all deferredStartup carries: the tools load only when the browser
// exposes the API.

/**
 * @typedef {object} ToolResult
 * @property {{ type: "text"; text: string }[]} content
 * @property {boolean} [isError]
 */

/**
 * @typedef {object} ModelContextTool
 * @property {string} name
 * @property {string} [title]
 * @property {string} description
 * @property {object} inputSchema
 * @property {{ readOnlyHint?: boolean; untrustedContentHint?: boolean }} [annotations]
 * @property {(input: unknown) => Promise<ToolResult>} execute
 */

/**
 * @typedef {object} ModelContext
 * @property {(tool: ModelContextTool, options?: { signal?: AbortSignal }) => Promise<void> | void} registerTool
 */

/**
 * @typedef {object} WithModelContext
 * @property {Partial<ModelContext>} [modelContext]
 */

/** @returns {ModelContext | null} */
export function getModelContext() {
	const fromDocument = /** @type {WithModelContext} */ (document).modelContext;
	// Chrome's origin trial shipped it on navigator first (deprecated in 150);
	// read that only when document lacks it, so it never warns needlessly.
	const mc =
		fromDocument ?? /** @type {WithModelContext} */ (navigator).modelContext;
	return typeof mc?.registerTool === "function"
		? /** @type {ModelContext} */ (mc)
		: null;
}

/**
 * The token is known at build time only, so it comes in as a meta tag
 * instead of an Origin-Trial header, which must exist before the API is probed.
 * @param {string} token
 * @returns {void}
 */
export function injectOriginTrialToken(token) {
	const meta = document.createElement("meta");
	meta.httpEquiv = "origin-trial";
	meta.content = token;
	document.head.append(meta);
}

/**
 * @param {string | undefined} [token]
 * @returns {void}
 */
export function startWebMcp(token = import.meta.env.VITE_WEBMCP_OT_TOKEN) {
	if (token) injectOriginTrialToken(token);
	const mc = getModelContext();
	if (!mc) return;
	void import("./register.js").then((m) => m.registerWebMcpTools(mc));
}

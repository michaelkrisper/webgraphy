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

/** @returns {void} */
export function startWebMcp() {
	const mc = getModelContext();
	if (!mc) return;
	void import("./register.js").then((m) => m.registerWebMcpTools(mc));
}

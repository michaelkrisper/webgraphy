// Lets code outside the plot (the WebMCP tools) drive the viewport without a
// store write: ranges and fits must go through the chart's targets
// and rAF loop, so the mounted chart registers its handlers here.

/**
 * @typedef {object} ViewportCommands
 * @property {(kind: "x" | "y", id: string, range: { min: number; max: number }) => void} applyRange Sets one axis to an exact range, recorded in the zoom history.
 * @property {() => void} fitAll Fits every plotted axis to its data, like the Fit All button.
 */

/** @type {ViewportCommands | null} */
let current = null;

/**
 * Returns the unregister function, a no-op once a newer chart registered.
 * @param {ViewportCommands} commands
 * @returns {() => void}
 */
export function registerViewportCommands(commands) {
	current = commands;
	return () => {
		if (current === commands) current = null;
	};
}

/**
 * Runs `fn` against the mounted chart; false when no chart is mounted.
 * @param {(commands: ViewportCommands) => void} fn
 * @returns {boolean}
 */
export function runViewportCommand(fn) {
	if (!current) return false;
	fn(current);
	return true;
}

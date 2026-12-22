export class JSONParseError extends Error {
	/**
	 * @param {string} message
	 * @param {ErrorOptions} [options]
	 */
	constructor(message, options) {
		super(message, options);
		this.name = "JSONParseError";
	}
}

/**
 * Safely parses a JSON string, filtering out potentially dangerous keys
 * like __proto__ and constructor to prevent prototype pollution.
 * @param {string} text
 * @returns {unknown}
 */
export function secureJSONParse(text) {
	try {
		return JSON.parse(text, (key, value) => {
			if (key === "__proto__" || key === "constructor" || key === "prototype") {
				return undefined;
			}
			return value;
		});
	} catch (error) {
		throw new JSONParseError(
			error instanceof Error ? error.message : "Invalid JSON",
			{ cause: error },
		);
	}
}

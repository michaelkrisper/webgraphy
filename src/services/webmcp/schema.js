// The browser hands tool input over unvalidated (the spec only requires a
// JSON object), so every call is checked against the same schema the agent
// was given. Covers exactly the JSON Schema subset the tools use.

/**
 * @typedef {object} JsonSchema
 * @property {"object" | "string" | "number" | "integer" | "boolean"} [type]
 * @property {string} [description]
 * @property {Record<string, JsonSchema>} [properties]
 * @property {readonly string[]} [required]
 * @property {false} [additionalProperties]
 * @property {readonly (string | number)[]} [enum]
 * @property {number} [minimum]
 * @property {number} [maximum]
 * @property {number} [minLength]
 * @property {number} [maxLength]
 * @property {string} [pattern]
 * @property {readonly JsonSchema[]} [anyOf]
 */

/** @param {readonly unknown[]} values */
const list = (values) => values.map((v) => JSON.stringify(v)).join(", ");

/**
 * @param {JsonSchema} schema
 * @returns {string}
 */
function typeName(schema) {
	if (schema.anyOf) return schema.anyOf.map(typeName).join(" or ");
	if (schema.enum) return `one of ${list(schema.enum)}`;
	const article = schema.type === "integer" ? "an integer" : `a ${schema.type}`;
	if (schema.minimum !== undefined)
		return `${article} from ${schema.minimum} to ${schema.maximum}`;
	return article;
}

/**
 * @param {JsonSchema} schema
 * @param {unknown} value
 * @param {string} name
 * @returns {string | null}
 */
function check(schema, value, name) {
	if (schema.anyOf) {
		return schema.anyOf.some((s) => check(s, value, name) === null)
			? null
			: `"${name}" must be ${typeName(schema)}`;
	}
	const wrongType = `"${name}" must be ${typeName(schema)}`;
	switch (schema.type) {
		case "object": {
			if (typeof value !== "object" || value === null || Array.isArray(value))
				return "Input must be a JSON object";
			const obj = /** @type {Record<string, unknown>} */ (value);
			const props = schema.properties ?? {};
			for (const key of Object.keys(obj)) {
				// Own keys only: `in` would let "constructor" or "toString" through.
				if (!Object.hasOwn(props, key) && schema.additionalProperties === false) {
					const allowed = Object.keys(props);
					return allowed.length
						? `Unknown property "${key}". Allowed: ${allowed.join(", ")}`
						: `Unknown property "${key}". This tool takes no input`;
				}
			}
			for (const key of schema.required ?? []) {
				if (obj[key] === undefined || obj[key] === null)
					return `Missing required property "${key}"`;
			}
			for (const [key, prop] of Object.entries(props)) {
				// Agents often send null for an optional argument they mean to skip.
				if (obj[key] === undefined || obj[key] === null) continue;
				const error = check(prop, obj[key], key);
				if (error) return error;
			}
			return null;
		}
		case "string": {
			if (typeof value !== "string") return wrongType;
			if (schema.minLength !== undefined && value.trim().length < schema.minLength)
				return `"${name}" must not be empty`;
			if (schema.maxLength !== undefined && value.length > schema.maxLength)
				return `"${name}" must be at most ${schema.maxLength} characters`;
			if (schema.pattern && !new RegExp(schema.pattern).test(value))
				return `"${name}" has an invalid format: ${schema.description ?? schema.pattern}`;
			break;
		}
		case "number":
		case "integer": {
			if (typeof value !== "number" || !Number.isFinite(value)) return wrongType;
			if (schema.type === "integer" && !Number.isInteger(value)) return wrongType;
			if (
				(schema.minimum !== undefined && value < schema.minimum) ||
				(schema.maximum !== undefined && value > schema.maximum)
			)
				return wrongType;
			break;
		}
		case "boolean":
			if (typeof value !== "boolean") return wrongType;
			break;
	}
	if (
		schema.enum &&
		!schema.enum.includes(/** @type {string | number} */ (value))
	)
		return `"${name}" must be one of ${list(schema.enum)}`;
	return null;
}

/**
 * Null when `input` matches `schema`, else a message the agent can act on.
 * @param {JsonSchema} schema
 * @param {unknown} input
 * @returns {string | null}
 */
export function validateInput(schema, input) {
	return check(schema, input ?? {}, "input");
}

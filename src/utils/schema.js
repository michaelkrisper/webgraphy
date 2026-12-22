// Validation of data read back from storage or files. A schema checks an
// unknown value and returns a clean copy; objects drop keys they do not know.

/**
 * @template T
 * @typedef {(
 *   | { success: true; data: T; error?: undefined }
 *   | { success: false; error: SchemaError; data?: undefined }
 * )} ParseResult
 */

/**
 * @template T
 * @template {boolean} [Optional=boolean]
 * @typedef {object} Schema
 * @property {(value: unknown, path: string) => T} read Returns the checked value or throws a {@link SchemaError}.
 * @property {(value: unknown) => ParseResult<T>} safeParse
 * @property {Optional} optional Whether an object may leave the key out.
 */

/**
 * @template S
 * @typedef {S extends Schema<infer T> ? T : never} Infer
 */

export class SchemaError extends Error {}

/** @typedef {Record<string, Schema<unknown>>} Shape */
/**
 * @template {Shape} S
 * @typedef {{ [K in keyof S]: S[K] extends Schema<unknown, true> ? K : never }[keyof S]} OptionalKeys
 */
/**
 * @template {Shape} S
 * @typedef {{ [K in Exclude<keyof S, OptionalKeys<S>>]: Infer<S[K]> } & { [K in OptionalKeys<S>]?: Infer<S[K]> }} ObjectOf
 */

/**
 * @template T
 * @template {boolean} O
 * @param {O} optional
 * @param {Schema<T>["read"]} read
 * @returns {Schema<T, O>}
 */
function schema(optional, read) {
	return {
		optional,
		read,
		safeParse(value) {
			try {
				return { success: true, data: read(value, "") };
			} catch (error) {
				if (error instanceof SchemaError) return { success: false, error };
				throw error;
			}
		},
	};
}

/**
 * @param {string} path
 * @param {string} expected
 * @returns {never}
 */
function fail(path, expected) {
	throw new SchemaError(`${path || "value"}: expected ${expected}`);
}

/** @returns {Schema<string, false>} */
export const string = () =>
	schema(false, (v, path) =>
		typeof v === "string" ? v : fail(path, "a string"),
	);

/** @returns {Schema<boolean, false>} */
export const boolean = () =>
	schema(false, (v, path) =>
		typeof v === "boolean" ? v : fail(path, "a boolean"),
	);

/**
 * A finite number, optionally within `min`..`max` (both inclusive).
 * @returns {Schema<number, false>}
 */
export const number = (min = -Infinity, max = Infinity) =>
	schema(false, (v, path) =>
		Number.isFinite(v) &&
		/** @type {number} */ (v) >= min &&
		/** @type {number} */ (v) <= max
			? /** @type {number} */ (v)
			: fail(path, "a finite number in range"),
	);

/**
 * @template {string} const T
 * @param {readonly T[]} values
 * @returns {Schema<T, false>}
 */
export const oneOf = (values) =>
	schema(false, (v, path) =>
		values.includes(/** @type {T} */ (v))
			? /** @type {T} */ (v)
			: fail(path, values.join(" | ")),
	);

/**
 * @template T
 * @param {Schema<T>} item
 * @returns {Schema<T[], false>}
 */
export const array = (item) =>
	schema(false, (v, path) =>
		Array.isArray(v)
			? Array.from(v, (entry, i) => item.read(entry, `${path}[${i}]`))
			: fail(path, "an array"),
	);

/**
 * @template {Shape} S
 * @param {S} shape
 * @param {(value: ObjectOf<S>) => boolean} [valid]
 * @returns {Schema<ObjectOf<S>, false>}
 */
export const object = (shape, valid) =>
	schema(false, (v, path) => {
		if (typeof v !== "object" || v === null || Array.isArray(v))
			return fail(path, "an object");
		const raw = /** @type {Record<string, unknown>} */ (v);
		/** @type {Record<string, unknown>} */
		const out = {};
		for (const [key, field] of Object.entries(shape)) {
			const value = field.read(raw[key], path ? `${path}.${key}` : key);
			if (value !== undefined) out[key] = value;
		}
		if (valid && !valid(/** @type {ObjectOf<S>} */ (out)))
			fail(path, "consistent values");
		return /** @type {ObjectOf<S>} */ (out);
	});

/**
 * @template T
 * @param {Schema<T>} inner
 * @returns {Schema<T | undefined, true>}
 */
export const optional = (inner) =>
	schema(true, (v, path) => (v === undefined ? v : inner.read(v, path)));

/**
 * `fallback` stands in for a missing value; a wrong one still fails.
 * @template T
 * @param {Schema<T>} inner
 * @param {T} fallback
 * @returns {Schema<T, false>}
 */
export const withDefault = (inner, fallback) =>
	schema(false, (v, path) => (v === undefined ? fallback : inner.read(v, path)));

/**
 * Like {@link optional}, but a wrong value counts as missing too.
 * @template T
 * @param {Schema<T>} inner
 * @returns {Schema<T | undefined, true>}
 */
export const lenient = (inner) => schema(true, (v) => inner.safeParse(v).data);

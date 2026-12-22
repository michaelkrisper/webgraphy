// Validation of data read back from storage or files. A schema checks an
// unknown value and returns a clean copy; objects drop keys they do not know.

export type ParseResult<T> =
	| { success: true; data: T; error?: undefined }
	| { success: false; error: SchemaError; data?: undefined };

export interface Schema<T, Optional extends boolean = boolean> {
	/** Returns the checked value or throws a {@link SchemaError}. */
	read(value: unknown, path: string): T;
	safeParse(value: unknown): ParseResult<T>;
	/** Whether an object may leave the key out. */
	readonly optional: Optional;
}

export type Infer<S> = S extends Schema<infer T> ? T : never;

export class SchemaError extends Error {}

type Shape = Record<string, Schema<unknown>>;
type OptionalKeys<S extends Shape> = {
	[K in keyof S]: S[K] extends Schema<unknown, true> ? K : never;
}[keyof S];
type ObjectOf<S extends Shape> = {
	[K in Exclude<keyof S, OptionalKeys<S>>]: Infer<S[K]>;
} & { [K in OptionalKeys<S>]?: Infer<S[K]> };

function schema<T, O extends boolean>(
	optional: O,
	read: Schema<T>["read"],
): Schema<T, O> {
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

function fail(path: string, expected: string): never {
	throw new SchemaError(`${path || "value"}: expected ${expected}`);
}

export const string = (): Schema<string, false> =>
	schema(false, (v, path) =>
		typeof v === "string" ? v : fail(path, "a string"),
	);

export const boolean = (): Schema<boolean, false> =>
	schema(false, (v, path) =>
		typeof v === "boolean" ? v : fail(path, "a boolean"),
	);

/** A finite number, optionally within `min`..`max` (both inclusive). */
export const number = (
	min = -Infinity,
	max = Infinity,
): Schema<number, false> =>
	schema(false, (v, path) =>
		Number.isFinite(v) && (v as number) >= min && (v as number) <= max
			? (v as number)
			: fail(path, "a finite number in range"),
	);

export const oneOf = <const T extends string>(
	values: readonly T[],
): Schema<T, false> =>
	schema(false, (v, path) =>
		values.includes(v as T) ? (v as T) : fail(path, values.join(" | ")),
	);

export const array = <T>(item: Schema<T>): Schema<T[], false> =>
	schema(false, (v, path) =>
		Array.isArray(v)
			? Array.from(v, (entry, i) => item.read(entry, `${path}[${i}]`))
			: fail(path, "an array"),
	);

export const object = <S extends Shape>(
	shape: S,
	valid?: (value: ObjectOf<S>) => boolean,
): Schema<ObjectOf<S>, false> =>
	schema(false, (v, path) => {
		if (typeof v !== "object" || v === null || Array.isArray(v))
			return fail(path, "an object");
		const raw = v as Record<string, unknown>;
		const out: Record<string, unknown> = {};
		for (const [key, field] of Object.entries(shape)) {
			const value = field.read(raw[key], path ? `${path}.${key}` : key);
			if (value !== undefined) out[key] = value;
		}
		if (valid && !valid(out as ObjectOf<S>)) fail(path, "consistent values");
		return out as ObjectOf<S>;
	});

export const optional = <T>(inner: Schema<T>): Schema<T | undefined, true> =>
	schema(true, (v, path) => (v === undefined ? v : inner.read(v, path)));

/** `fallback` stands in for a missing value; a wrong one still fails. */
export const withDefault = <T>(
	inner: Schema<T>,
	fallback: T,
): Schema<T, false> =>
	schema(false, (v, path) => (v === undefined ? fallback : inner.read(v, path)));

/** Like {@link optional}, but a wrong value counts as missing too. */
export const lenient = <T>(inner: Schema<T>): Schema<T | undefined, true> =>
	schema(true, (v) => inner.safeParse(v).data);

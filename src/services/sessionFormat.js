/**
 * The format of session files (`.webgraphy`): the whole workspace in one file.
 *
 * Layout, gzip-compressed as a whole (CompressionStream, no dependency):
 *
 *   8 B   magic "WEBGRAPH"
 *   u32   format version (little-endian)
 *   u32   header length N in bytes
 *   N B   UTF-8 JSON header: app state + dataset/column metadata
 *   0-3 B zero padding to a 4-byte boundary
 *   ...   column data: raw little-endian Float32 values, each column at the
 *         `offset` its header entry names (relative to this section)
 */
/** @import { GraphSnapshot } from "../store/graphStore.js" */
import { logger } from "../utils/logger.js";
import * as z from "../utils/schema.js";
import { APP_VERSION } from "../version.js";
/** @import { DataColumn, Dataset } from "./persistence.js" */
import { ConfigSchema, parseViewport } from "./persistenceSchemas.js";

export const SESSION_FORMAT_VERSION = 1;
const MAGIC = "WEBGRAPH";
const PREAMBLE_BYTES = MAGIC.length + 8;

export class SessionError extends Error {}

// Numbers JSON cannot carry exactly (the ±Infinity bounds of an all-NaN
// column) travel as their `String()` form, which also round-trips every double.
/**
 * @param {number} n
 * @returns {string}
 */
const encodeNumber = (n) => String(n);
const decodeNumber = Number;

const ColumnSchema = z.object({
	name: z.string(),
	isFloat64: z.boolean(),
	refPoint: z.string(),
	bounds: z.object({ min: z.string(), max: z.string() }),
	formula: z.optional(z.string()),
	categoryLabels: z.optional(z.array(z.string())),
	/** Byte offset into the column data section. */
	offset: z.number(),
	/** Number of Float32 values. */
	length: z.number(),
});

const DatasetSchema = z.object({
	id: z.string(),
	name: z.string(),
	rowCount: z.number(),
	xAxisColumn: z.string(),
	xAxisId: z.string(),
	demo: z.optional(z.boolean()),
	columns: z.array(ColumnSchema),
});

const HeaderSchema = z.object({
	app: z.string(),
	createdAt: z.string(),
	config: ConfigSchema,
	datasets: z.array(DatasetSchema),
});

/**
 * The viewport is parsed by persistence's repairing parser, not the schema.
 * @typedef {z.Infer<typeof HeaderSchema> & { viewport: unknown }} SessionHeader
 */

/**
 * @typedef {Omit<GraphSnapshot, "datasets"> & { datasets: Dataset[] }} SessionContent
 */

/**
 * @param {Uint8Array[]} chunks
 * @returns {ReadableStream<BufferSource>}
 */
function streamOf(chunks) {
	return new ReadableStream({
		start(controller) {
			for (const c of chunks) controller.enqueue(/** @type {BufferSource} */ (c));
			controller.close();
		},
	});
}

/**
 * @param {Uint8Array[]} chunks
 * @param {CompressionStream | DecompressionStream} stream
 * @returns {Promise<ArrayBuffer>}
 */
async function transform(chunks, stream) {
	return new Response(streamOf(chunks).pipeThrough(stream)).arrayBuffer();
}

/**
 * Serialises a workspace into the gzip-compressed session format.
 * @param {SessionContent} content
 * @returns {Promise<Uint8Array>}
 */
export async function encodeSession(content, createdAt = new Date()) {
	/** @type {Uint8Array[]} */
	const columnBytes = [];
	let offset = 0;
	/** @type {SessionHeader["datasets"]} */
	const datasets = content.datasets.map((ds) => ({
		id: ds.id,
		name: ds.name,
		rowCount: ds.rowCount,
		xAxisColumn: ds.xAxisColumn,
		xAxisId: ds.xAxisId,
		...(ds.demo && { demo: /** @type {const} */ (true) }),
		columns: ds.data.map((col, i) => {
			const bytes = new Uint8Array(
				col.data.buffer,
				col.data.byteOffset,
				col.data.byteLength,
			);
			columnBytes.push(bytes);
			const entry = {
				name: ds.columns[i] ?? `Column ${i + 1}`,
				isFloat64: col.isFloat64,
				refPoint: encodeNumber(col.refPoint),
				bounds: {
					min: encodeNumber(col.bounds.min),
					max: encodeNumber(col.bounds.max),
				},
				...(col.formula !== undefined && { formula: col.formula }),
				...(col.categoryLabels && { categoryLabels: col.categoryLabels }),
				offset,
				length: col.data.length,
			};
			offset += bytes.byteLength;
			return entry;
		}),
	}));
	/** @type {SessionHeader} */
	const header = {
		app: APP_VERSION,
		createdAt: createdAt.toISOString(),
		viewport: { xAxes: content.xAxes, yAxes: content.yAxes },
		config: {
			series: content.series,
			legendVisible: content.legendVisible,
			crosshairVisible: content.crosshairVisible,
		},
		datasets,
	};
	const json = new TextEncoder().encode(JSON.stringify(header));
	const padding = (4 - ((PREAMBLE_BYTES + json.length) % 4)) % 4;
	const preamble = new Uint8Array(PREAMBLE_BYTES + json.length + padding);
	preamble.set(new TextEncoder().encode(MAGIC));
	const view = new DataView(preamble.buffer);
	view.setUint32(MAGIC.length, SESSION_FORMAT_VERSION, true);
	view.setUint32(MAGIC.length + 4, json.length, true);
	preamble.set(json, PREAMBLE_BYTES);
	return new Uint8Array(
		await transform([preamble, ...columnBytes], new CompressionStream("gzip")),
	);
}

const NOT_A_SESSION = "this is not a WebGraphy session file";
const CORRUPT = "the session file is damaged or incomplete";

/**
 * Parses and validates a session file; throws {@link SessionError} with a user-facing reason.
 * @param {ArrayBuffer} input
 * @returns {Promise<SessionContent>}
 */
export async function decodeSession(input) {
	let bytes = new Uint8Array(input);
	if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
		try {
			bytes = new Uint8Array(
				await transform([bytes], new DecompressionStream("gzip")),
			);
		} catch {
			throw new SessionError(CORRUPT);
		}
	}
	if (
		bytes.length < PREAMBLE_BYTES ||
		new TextDecoder().decode(bytes.subarray(0, MAGIC.length)) !== MAGIC
	) {
		throw new SessionError(NOT_A_SESSION);
	}
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const version = view.getUint32(MAGIC.length, true);
	if (version > SESSION_FORMAT_VERSION) {
		throw new SessionError(
			`it was saved by a newer version of WebGraphy (format ${version}) — reload to update the app`,
		);
	}
	if (version < 1) throw new SessionError(CORRUPT);
	const jsonLength = view.getUint32(MAGIC.length + 4, true);
	const jsonEnd = PREAMBLE_BYTES + jsonLength;
	if (jsonEnd > bytes.length) throw new SessionError(CORRUPT);

	/** @type {unknown} */
	let raw;
	try {
		raw = JSON.parse(
			new TextDecoder("utf-8", { fatal: true }).decode(
				bytes.subarray(PREAMBLE_BYTES, jsonEnd),
			),
		);
	} catch {
		throw new SessionError(CORRUPT);
	}
	const parsed = HeaderSchema.safeParse(raw);
	if (!parsed.success) {
		logger.error("Invalid session header", { error: parsed.error });
		throw new SessionError(CORRUPT);
	}
	const header = parsed.data;

	const dataStart = jsonEnd + ((4 - (jsonEnd % 4)) % 4);
	const dataBytes = bytes.length - dataStart;
	/** @type {Set<string>} */
	const ids = new Set();
	const datasets = header.datasets.map((ds) => {
		if (ids.has(ds.id)) throw new SessionError(CORRUPT);
		ids.add(ds.id);
		if (
			!Number.isInteger(ds.rowCount) ||
			ds.rowCount < 0 ||
			!ds.columns.some((c) => c.name === ds.xAxisColumn)
		)
			throw new SessionError(CORRUPT);
		return {
			id: ds.id,
			name: ds.name,
			rowCount: ds.rowCount,
			xAxisColumn: ds.xAxisColumn,
			xAxisId: ds.xAxisId,
			...(ds.demo && { demo: /** @type {const} */ (true) }),
			columns: ds.columns.map((c) => c.name),
			data: ds.columns.map((c) => {
				const end = c.offset + c.length * 4;
				if (
					!Number.isInteger(c.offset) ||
					!Number.isInteger(c.length) ||
					c.offset < 0 ||
					c.length < 0 ||
					c.offset % 4 ||
					end > dataBytes
				)
					throw new SessionError(CORRUPT);
				// A copy per column: workers may transfer a column's buffer, which
				// must not detach its neighbours.
				const start = bytes.byteOffset + dataStart + c.offset;
				/** @type {DataColumn} */
				const col = {
					isFloat64: c.isFloat64,
					refPoint: decodeNumber(c.refPoint),
					bounds: {
						min: decodeNumber(c.bounds.min),
						max: decodeNumber(c.bounds.max),
					},
					data: new Float32Array(
						/** @type {ArrayBuffer} */ (
							bytes.buffer.slice(start, start + c.length * 4)
						),
					),
				};
				if (c.formula !== undefined) col.formula = c.formula;
				if (c.categoryLabels) col.categoryLabels = c.categoryLabels;
				return col;
			}),
		};
	});
	return {
		...parseViewport(/** @type {{ viewport?: unknown }} */ (raw).viewport),
		...header.config,
		datasets,
	};
}

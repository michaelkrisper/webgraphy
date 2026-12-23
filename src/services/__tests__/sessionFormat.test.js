import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
	column,
	dataset,
	series,
	store,
} from "../../store/__tests__/workspace.js";
import {
	decodeSession,
	encodeSession,
	SESSION_FORMAT_VERSION,
	SessionError,
} from "../sessionFormat.js";

/** Bit patterns a comparison by value would miss: NaN payload, -0, subnormal. */
const tricky = () =>
	new Float32Array(
		new Uint32Array([0x7fc00001, 0x80000000, 0x00000001, 0x3f800000]).buffer,
	);

function workspace() {
	const { xAxes, yAxes } = store();
	return {
		datasets: [
			dataset("ds-1", {
				xAxisId: "axis-1",
				rowCount: 4,
				columns: ["Time", "Value", "Kind", "Twice"],
				data: [
					column([0, 1000, 2000, 3000], {
						isFloat64: true,
						refPoint: 1_700_000_000_000.5,
					}),
					column([1, 2, 3, 4], { data: tricky() }),
					column([0, 1, 1, 0], { categoryLabels: ["a", "b"] }),
					// Nothing finite in it: bounds JSON has no words for.
					column([NaN, NaN, NaN, NaN], { formula: "[Value] * 2" }),
				],
			}),
			dataset("ds-2", { xAxisId: "axis-2", demo: true }),
		],
		series: [
			series("s-1", { lineWidth: 2.5, lineStyle: "dashed", hidden: true }),
			series("s-2", { sourceId: "ds-2" }),
		],
		xAxes: xAxes.with(0, { ...xAxes[0], min: 12.5, max: 99.25, name: "When" }),
		yAxes: yAxes.with(2, { ...yAxes[2], min: 0.1, max: 1000, scale: "log" }),
		legendVisible: false,
		crosshairVisible: true,
	};
}

const bits = ({ data }) =>
	Array.from(new Uint32Array(data.buffer, data.byteOffset, data.length));

const decode = (bytes) => decodeSession(new Uint8Array(bytes).buffer);

describe("a session file", () => {
	it("brings back the workspace, every number to the bit", async () => {
		const before = workspace();
		const file = await encodeSession(before);
		const after = await decode(file);

		assert.deepEqual([...file.subarray(0, 2)], [0x1f, 0x8b], "gzip");
		assert.deepEqual(after, before);
		assert.deepEqual(
			after.datasets[0].data.map(bits),
			before.datasets[0].data.map(bits),
		);
	});

	it("gives every column a buffer of its own", async () => {
		// Sending one to a worker must not take the others along.
		const { datasets } = await decode(await encodeSession(workspace()));
		const buffers = datasets.flatMap((ds) => ds.data.map((c) => c.data.buffer));
		assert.equal(new Set(buffers).size, buffers.length);
	});

	it("holds of a larger buffer only the column", async () => {
		const content = workspace();
		content.datasets[0].data[0].data = new Float32Array([
			9, 8, 1, 2, 3, 4, 7,
		]).subarray(2, 6);
		const { datasets } = await decode(await encodeSession(content));
		assert.deepEqual([...datasets[0].data[0].data], [1, 2, 3, 4]);
	});
});

describe("reading a session file", () => {
	const HEADER_AT = 16;

	/** The file without gzip, so that it can be damaged on purpose. */
	const container = async () =>
		new Response(
			new Blob([await encodeSession(workspace())])
				.stream()
				.pipeThrough(new DecompressionStream("gzip")),
		).bytes();

	/** The container after `edit` changed its JSON header. */
	async function withHeader(edit) {
		const raw = await container();
		const end = HEADER_AT + new DataView(raw.buffer).getUint32(12, true);
		const header = JSON.parse(
			new TextDecoder().decode(raw.subarray(HEADER_AT, end)),
		);
		edit(header);
		// Spaces instead of moving the numbers: the data stays where it is.
		const json = new TextEncoder().encode(
			JSON.stringify(header).padEnd(Math.ceil(end / 4) * 4 + 64 - HEADER_AT),
		);
		const file = new Uint8Array(
			HEADER_AT + json.length + raw.length - Math.ceil(end / 4) * 4,
		);
		file.set(raw.subarray(0, HEADER_AT));
		file.set(json, HEADER_AT);
		file.set(raw.subarray(Math.ceil(end / 4) * 4), HEADER_AT + json.length);
		new DataView(file.buffer).setUint32(12, json.length, true);
		return file;
	}

	/** The container with another number at `at`. */
	async function withNumber(at, value) {
		const file = await container();
		new DataView(file.buffer).setUint32(at, value, true);
		return file;
	}

	it("works without gzip, too", async () => {
		assert.deepEqual(await decode(await container()), workspace());
		assert.deepEqual(await decode(await withHeader(() => {})), workspace());
	});

	it("drops an impossible line width, not the settings around it", async () => {
		const file = await withHeader(({ config }) => {
			config.series[0].lineWidth = 99;
		});
		const [first] = (await decode(file)).series;
		assert.equal(first.lineWidth, undefined);
		assert.equal(first.lineStyle, "dashed");
	});

	const refused = {
		"another kind of file": [
			async () => new TextEncoder().encode("Time,Value\n1,2\n"),
			/not a WebGraphy session/,
		],
		"an empty file": [async () => new Uint8Array(0), /not a WebGraphy session/],
		"a format of the future": [
			() => withNumber(8, SESSION_FORMAT_VERSION + 1),
			/newer version of WebGraphy/,
		],
		"format 0": [() => withNumber(8, 0), /damaged/],
		"half a file": [
			async () => (await encodeSession(workspace())).subarray(0, 200),
			/damaged/,
		],
		"a header longer than the file": [() => withNumber(12, 1e6), /damaged/],
		"a header that is not JSON": [
			() => withNumber(HEADER_AT, 0x7c7c7c7c),
			/damaged/,
		],
		"a series without its fields": [
			() => withHeader(({ config }) => (config.series[0] = { id: "x" })),
			/damaged/,
		],
		"a column beyond the end": [
			() => withHeader((h) => (h.datasets[0].columns[0].length = 1e6)),
			/damaged/,
		],
		"a column between two numbers": [
			() => withHeader((h) => (h.datasets[0].columns[0].offset = 2)),
			/damaged/,
		],
		"two datasets with one id": [
			() => withHeader((h) => (h.datasets[1].id = "ds-1")),
			/damaged/,
		],
		"an x column that does not exist": [
			() => withHeader((h) => (h.datasets[0].xAxisColumn = "Nope")),
			/damaged/,
		],
	};
	for (const [what, [file, message]] of Object.entries(refused))
		it(`refuses ${what}`, async () => {
			await assert.rejects(
				async () => decode(await file()),
				(error) => error instanceof SessionError && message.test(error.message),
			);
		});
});

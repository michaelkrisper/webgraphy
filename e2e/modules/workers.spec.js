import { expect, test } from "./blank.js";

/** The real workers, called as the app does. */

const SETTINGS = {
	delimiter: ",",
	decimalPoint: ".",
	startRow: 1,
	columnConfigs: ["t", "v"].map((name, index) => ({
		index,
		name,
		type: "numeric",
	})),
	xAxisColumn: "t",
};

/** Parses `text`; resolves to the values of each column, or the error. */
const parse = (page, text, type) =>
	page.evaluate(
		async ([text, type, settings]) => {
			const { connect } = await import("/src/workers/calls.js");
			const parser = connect(
				new URL("/src/workers/parser.worker.js", location.href),
			);
			try {
				const file = new File([text], `data.${type}`);
				const [ds] = await parser("parseData", file, type, settings);
				return Object.fromEntries(
					ds.data.map(({ data, refPoint }, i) => [
						ds.columns[i],
						Array.from(data, (v) => v + refPoint),
					]),
				);
			} catch (error) {
				return error.message;
			}
		},
		[text, type, SETTINGS],
	);

/** Always through the same connection. */
const calculate = (page, formula) =>
	page.evaluate(async (formula) => {
		const { connect } = await import("/src/workers/calls.js");
		globalThis.formulaWorker ??= connect(
			new URL("/src/workers/formula.worker.js", location.href),
		);
		try {
			const { column } = await globalThis.formulaWorker("evaluateFormulaSync", {
				formula,
				columns: ["t"],
				columnData: [{ refPoint: 0, data: new Float32Array([1, 2, 3]) }],
				rowCount: 3,
			});
			return Array.from(column.data, (v) => v + column.refPoint);
		} catch (error) {
			return error.message;
		}
	}, formula);

test("the parser answers with columns or with the reason", async ({ page }) => {
	expect(await parse(page, "t,v\n0,1.5\n1,2.5", "csv")).toEqual({
		t: [0, 1],
		v: [1.5, 2.5],
	});
	expect(await parse(page, "{ nonsense", "json")).toMatch(/JSON/);
	expect(await parse(page, '[{"t":0,"v":1},{"t":1,"v":2}]', "json")).toEqual({
		t: [0, 1],
		v: [1, 2],
	});
});

test("the parser gives a taste of a JSON file", async ({ page }) => {
	const preview = await page.evaluate(async () => {
		const { connect } = await import("/src/workers/calls.js");
		const parser = connect(
			new URL("/src/workers/parser.worker.js", location.href),
		);
		const rows = Array.from({ length: 50 }, (_, t) => ({ t }));
		return parser("previewJSON", new File([JSON.stringify(rows)], "a.json"), 2);
	});
	expect(preview).toEqual({
		preview: '[{"t":0},{"t":1}]',
		previewTruncated: true,
	});
});

test("formulas are computed, or the reason why not", async ({ page }) => {
	expect(await calculate(page, "[t] * 2 + 1")).toEqual([3, 5, 7]);
	expect(await calculate(page, "[nope] * 2")).toMatch(/nope/);
});

test("work goes on after a worker has crashed", async ({ page }) => {
	const worker = "**/formula.worker.js";
	await page.route(worker, (route) =>
		route.fulfill({
			contentType: "text/javascript",
			body: "onmessage = () => setTimeout(() => { throw new Error('crash') })",
		}),
	);
	expect(await calculate(page, "[t]")).toMatch(/crash/);
	await page.unroute(worker);
	expect(await calculate(page, "[t]")).toEqual([1, 2, 3]);
});

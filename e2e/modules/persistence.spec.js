import { expect, pressToast, test, toasts } from "./blank.js";

const PERSISTENCE = "/src/services/persistence.js";

/** Calls `persistence[method](...args)` on the page. */
const call = (page, method, ...args) =>
	page.evaluate(
		async ([module, method, args]) =>
			(await import(module)).persistence[method](...args),
		[PERSISTENCE, method, args],
	);

/** Saves a small dataset per id and waits until they are written. */
const saveDatasets = (page, ...ids) =>
	page.evaluate(
		async ([module, ids]) => {
			const { persistence } = await import(module);
			for (const id of ids)
				persistence.saveDataset({
					id,
					name: `Data ${id}`,
					columns: ["t", "v"],
					rowCount: 2,
					xAxisColumn: "t",
					xAxisId: "axis-1",
					data: [0, 0.1].map((start) => ({
						isFloat64: false,
						refPoint: 1.5,
						bounds: { min: start, max: 1 },
						data: new Float32Array([start, NaN]),
					})),
				});
			await persistence.flushAll();
		},
		[PERSISTENCE, ids],
	);

const savedIds = async (page) =>
	(await call(page, "getAllDatasets")).map((ds) => ds.id);

/** Puts a value into the store by hand, as an older version may have. */
const putRaw = (page, store, value, key) =>
	page.evaluate(
		async ([store, value, key]) => {
			const { persistence } = await import("/src/services/persistence.js");
			// Creates the database.
			await persistence.loadAppState();
			await new Promise((resolve, reject) => {
				const open = indexedDB.open("webgraphy-db");
				open.onsuccess = () => {
					const tx = open.result.transaction(store, "readwrite");
					tx.objectStore(store).put(value, key);
					tx.oncomplete = () => {
						open.result.close();
						resolve();
					};
					tx.onerror = () => reject(tx.error);
				};
			});
		},
		[store, value, key],
	);

const xAxis = { id: "axis-1", name: "", min: 0, max: 5, showGrid: true };
const state = {
	xAxes: [{ ...xAxis, xMode: "date", scale: "linear" }],
	yAxes: [
		{ ...xAxis, min: 1, scale: "log", position: "left", color: "#123456" },
	],
	series: [
		{
			id: "s",
			sourceId: "a",
			name: "S",
			yColumn: "v",
			yAxisId: "axis-1",
			pointStyle: "none",
			pointColor: "#000000",
			lineStyle: "dashed",
			lineColor: "#000000",
			lineWidth: 2,
		},
	],
	legendVisible: false,
	crosshairVisible: true,
};

test("what is saved is there after a reload", async ({ page }) => {
	await call(page, "saveAppState", state);
	await saveDatasets(page, "a", "b");
	await page.reload();

	expect(await call(page, "loadAppState")).toEqual(state);
	const [a] = await call(page, "getAllDatasets");
	expect(a).toMatchObject({ id: "a", name: "Data a", rowCount: 2 });
	// Playwright hands typed arrays over as such.
	expect(a.data[1].data).toEqual(new Float32Array([0.1, NaN]));

	await call(page, "deleteDataset", "a");
	await call(page, "clearAppState");
	await page.reload();
	expect(await savedIds(page)).toEqual(["b"]);
	expect(await call(page, "loadAppState")).toBe(null);
});

test("a dataset that waits to be saved is written when the page goes", async ({
	page,
}) => {
	await page.evaluate(async (module) => {
		const { persistence } = await import(module);
		await persistence.getAllDatasets();
		persistence.saveDataset({ id: "late", columns: [], data: [], rowCount: 0 });
	}, PERSISTENCE);
	await page.reload();
	await expect.poll(() => savedIds(page)).toEqual(["late"]);
});

test("reads what older versions wrote", async ({ page }) => {
	await putRaw(
		page,
		"app_state",
		{
			xAxes: state.xAxes,
			yAxes: state.yAxes,
			series: state.series,
			axisTitles: { x: "", y: "" },
		},
		"webgraphy-state",
	);
	await putRaw(page, "datasets", {
		id: "old",
		name: "old",
		columns: ["v", "Time"],
		rowCount: 1,
		data: [{ data: { 0: 7 } }, {}],
	});

	const migrated = { ...state, legendVisible: true };
	expect(await call(page, "loadAppState")).toEqual(migrated);
	await page.reload();
	expect(await call(page, "loadAppState")).toEqual(migrated);

	const [old] = await call(page, "getAllDatasets");
	expect(old).toMatchObject({ xAxisColumn: "Time", xAxisId: "axis-1" });
	expect(old.data[0].data).toEqual(new Float32Array([7]));
});

test("takes settings it does not understand as none", async ({ page }) => {
	await call(page, "saveViewport", { xAxes: [], yAxes: [] });
	await call(page, "saveConfig", { series: "all of them" });
	expect(await call(page, "loadAppState")).toBe(null);
});

test("a dataset too large for the storage does not cost the others", async ({
	page,
}) => {
	await page.evaluate(() => {
		const { put } = IDBObjectStore.prototype;
		IDBObjectStore.prototype.put = function (value, key) {
			if (value.id === "big") throw new DOMException("full", "QuotaExceededError");
			if (value.id === "odd") throw new Error("odd");
			return put.call(this, value, key);
		};
	});
	await saveDatasets(page, "small", "big", "odd", "other");
	expect(await savedIds(page)).toEqual(["other", "small"]);
	expect(await toasts(page)).toEqual([
		[
			"error",
			'Browser storage is full — dataset "Data big" was not saved. Free space or remove datasets.',
			"",
		],
		["error", 'Could not save dataset "Data odd" to browser storage.', ""],
	]);
});

test("says so once when settings or a deletion fail", async ({ page }) => {
	await page.evaluate(() => {
		IDBObjectStore.prototype.put = IDBObjectStore.prototype.delete = () => {
			throw new Error("broken");
		};
	});
	await call(page, "saveAppState", state);
	await call(page, "saveAppState", state);
	await call(page, "deleteDataset", "a");
	expect((await toasts(page)).map(([, message]) => message)).toEqual([
		"Could not save chart settings to browser storage.",
		"Could not remove a dataset from browser storage — it may reappear after a reload.",
	]);
});

test("storage it cannot read is an error, not an empty workspace", async ({
	page,
}) => {
	// A version from the future.
	await page.evaluate(
		() =>
			new Promise((resolve) => {
				indexedDB.open("webgraphy-db", 99).onsuccess = (e) => {
					e.target.result.close();
					resolve();
				};
			}),
	);
	await expect(call(page, "loadAppState")).rejects.toThrow();
	await expect(call(page, "getAllDatasets")).rejects.toThrow();

	// Once it is readable again, so is the module; but writing stays off.
	await call(page, "disable");
	await page.evaluate(
		() =>
			new Promise((resolve) => {
				indexedDB.deleteDatabase("webgraphy-db").onsuccess = resolve;
			}),
	);
	await saveDatasets(page, "a");
	await call(page, "saveAppState", state);
	expect(await call(page, "loadAppState")).toBe(null);
	expect(await savedIds(page)).toEqual([]);
});

test("asks once to keep the data for good", async ({ page }) => {
	const asked = await page.evaluate(async (module) => {
		let asked = 0;
		navigator.storage.persist = async () => {
			asked++;
			return true;
		};
		const { persistence, onStorageChange } = await import(module);
		let changes = 0;
		const stop = onStorageChange(() => changes++);
		for (const id of ["a", "b"]) {
			persistence.saveDataset({ id, columns: [], data: [], rowCount: 0 });
			await persistence.flushAll();
		}
		stop();
		await persistence.deleteDataset("a");
		// Two writes and the answer of the browser.
		return { asked, changes };
	}, PERSISTENCE);
	expect(asked).toEqual({ asked: 1, changes: 3 });
	const info = await call(page, "getStorageInfo");
	expect(info.quota).toBeGreaterThan(info.usage);
});

test("a reset removes the database and only WebGraphy's own settings", async ({
	page,
}) => {
	await page.evaluate(() => {
		for (const key of ["webgraphy-export", "theme", "other-app"])
			localStorage.setItem(key, "1");
	});
	await saveDatasets(page, "a");
	await call(page, "resetAll");
	expect(
		await page.evaluate(async () => [
			Object.keys(localStorage),
			(await indexedDB.databases()).length,
		]),
	).toEqual([["other-app"], 0]);
});

test.describe("two tabs", () => {
	const READ_ONLY = [
		"info",
		"WebGraphy is open in another tab. Changes in this tab are not saved.",
		"",
	];
	const WRITER_GONE = [
		"info",
		"WebGraphy was closed in the other tab.",
		"Reload to edit here",
	];
	const load = (page) =>
		page.evaluate((m) => import(m).then(() => {}), PERSISTENCE);

	test("only the first one writes, until it is gone", async ({
		page,
		context,
	}) => {
		await saveDatasets(page, "first");
		const second = await context.newPage();
		await second.goto("/blank.html");
		await load(second);
		await expect.poll(() => toasts(second)).toEqual([READ_ONLY]);

		expect(await savedIds(second)).toEqual(["first"]);
		await saveDatasets(second, "second");
		await call(second, "deleteDataset", "first");
		await call(second, "saveAppState", state);
		expect(await savedIds(page)).toEqual(["first"]);

		// A reload of the first tab does not hand its place to the other one.
		await page.reload();
		await saveDatasets(page, "again");
		await second.waitForTimeout(1700);
		expect(await toasts(second)).toEqual([READ_ONLY]);

		await page.close();
		await expect.poll(() => toasts(second)).toEqual([WRITER_GONE]);
		await Promise.all([second.waitForEvent("load"), pressToast(second)]);
		await saveDatasets(second, "second");
		expect(await savedIds(second)).toEqual(["again", "first", "second"]);
	});

	test("an update in one tab closes the storage of the other", async ({
		page,
		context,
	}) => {
		await saveDatasets(page, "a");
		const newer = await context.newPage();
		await newer.goto("/blank.html");
		await newer.evaluate(
			() =>
				new Promise((resolve) => {
					indexedDB.open("webgraphy-db", 3).onsuccess = resolve;
				}),
		);
		expect(await toasts(page)).toEqual([
			[
				"info",
				"WebGraphy was updated in another tab — reload to continue.",
				"Reload",
			],
		]);
		expect(await call(page, "isEnabled")).toBe(false);
	});

	test("waits for an old tab that keeps the storage", async ({
		page,
		context,
	}) => {
		const older = await context.newPage();
		await older.goto("/blank.html");
		await older.evaluate(
			() =>
				new Promise((resolve) => {
					indexedDB.open("webgraphy-db", 1).onsuccess = (e) => {
						// Never answers to `versionchange`.
						window.db = e.target.result;
						resolve();
					};
				}),
		);
		const loading = call(page, "getAllDatasets");
		await expect
			.poll(async () => (await toasts(page)).map(([, message]) => message))
			.toEqual([
				"WebGraphy is open in another tab — close it to finish loading your saved data.",
			]);
		await older.close();
		expect(await loading).toEqual([]);
	});
});

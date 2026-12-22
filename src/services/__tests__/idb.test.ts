import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deleteDB, openDB } from "../idb";

/** A request or transaction the test settles by hand. */
class FakeRequest extends EventTarget {
	result: unknown;
	error: unknown = null;
	readyState = "pending";
	settle(type: "success" | "error", value?: unknown) {
		this.readyState = "done";
		if (type === "success") this.result = value;
		else this.error = value;
		this.dispatchEvent(new Event(type));
	}
}

class FakeTransaction extends EventTarget {
	error: unknown = null;
	request = new FakeRequest();
	objectStore = () => ({
		get: () => this.request,
		getAll: () => this.request,
		put: () => this.request,
		delete: () => this.request,
	});
}

class FakeDatabase extends EventTarget {
	objectStoreNames = [];
	createObjectStore = vi.fn();
	close = vi.fn();
	tx = new FakeTransaction();
	transaction = vi.fn(() => this.tx);
}

const callbacks = () => ({
	upgrade: vi.fn(),
	blocked: vi.fn(),
	blocking: vi.fn(),
	terminated: vi.fn(),
});

describe("idb", () => {
	let request: FakeRequest;
	let raw: FakeDatabase;

	beforeEach(() => {
		request = new FakeRequest();
		raw = new FakeDatabase();
		vi.stubGlobal("indexedDB", {
			open: vi.fn(() => request),
			deleteDatabase: vi.fn(() => request),
		});
	});
	afterEach(() => vi.unstubAllGlobals());

	async function open(cb = callbacks()) {
		const opening = openDB("db", 2, cb);
		request.settle("success", raw);
		return opening;
	}

	it("reports upgrade, blocked, versionchange and close", async () => {
		const cb = callbacks();
		const opening = openDB("db", 2, cb);
		request.result = raw;
		request.dispatchEvent(new Event("blocked"));
		request.dispatchEvent(new Event("upgradeneeded"));
		request.settle("success", raw);
		await opening;
		expect(cb.blocked).toHaveBeenCalledOnce();
		expect(cb.upgrade).toHaveBeenCalledExactlyOnceWith(raw);
		raw.dispatchEvent(new Event("versionchange"));
		expect(cb.blocking).toHaveBeenCalledExactlyOnceWith(raw);
		raw.dispatchEvent(new Event("close"));
		expect(cb.terminated).toHaveBeenCalledOnce();
	});

	it("rejects when the database cannot be opened", async () => {
		const opening = openDB("db", 2, callbacks());
		const error = new Error("denied");
		request.settle("error", error);
		await expect(opening).rejects.toBe(error);
	});

	it("reads values", async () => {
		const db = await open();
		const reading = db.get("s", "k");
		raw.tx.request.settle("success", 42);
		await expect(reading).resolves.toBe(42);
	});

	it("finishes a write only when its transaction completes", async () => {
		const db = await open();
		const done = vi.fn();
		const writing = db.put("s", { id: 1 }).then(done);
		expect(raw.transaction).toHaveBeenCalledWith("s", "readwrite");
		raw.tx.request.settle("success", 1);
		await Promise.resolve();
		expect(done).not.toHaveBeenCalled();
		raw.tx.dispatchEvent(new Event("complete"));
		await writing;
		expect(done).toHaveBeenCalledOnce();
	});

	it("rejects with the quota error of an aborted commit", async () => {
		const db = await open();
		const writing = db.put("s", { id: 1 });
		raw.tx.request.settle("success", 1);
		raw.tx.error = new DOMException("full", "QuotaExceededError");
		raw.tx.dispatchEvent(new Event("abort"));
		await expect(writing).rejects.toBe(raw.tx.error);
	});

	it("rejects with the error of a failed request", async () => {
		const db = await open();
		const removing = db.delete("s", "k");
		const error = new Error("request");
		raw.tx.request.settle("error", error);
		raw.tx.dispatchEvent(new Event("abort"));
		await expect(removing).rejects.toBe(error);
	});

	it("rejects instead of throwing when a write cannot start", async () => {
		const db = await open();
		raw.transaction.mockImplementation(() => {
			throw new DOMException("closing", "InvalidStateError");
		});
		await expect(db.put("s", {})).rejects.toThrow("closing");
	});

	it("deletes a database and reports a blocking tab", async () => {
		const blocked = vi.fn();
		const deleting = deleteDB("db", blocked);
		request.dispatchEvent(new Event("blocked"));
		expect(blocked).toHaveBeenCalledOnce();
		request.settle("success");
		await expect(deleting).resolves.toBeUndefined();
	});
});

import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";

import { connect, serve } from "../calls.js";

const URL_OF_WORKER = new URL("file:///some.worker.js");

/** @type {any[]} */
let workers;
let call;
beforeEach(() => {
	workers = [];
	call = connect(URL_OF_WORKER);
});

/** A worker whose answers the test gives by hand. */
globalThis.Worker = class {
	sent = [];
	terminated = false;
	constructor(url, options) {
		assert.deepEqual([url, options], [URL_OF_WORKER, { type: "module" }]);
		workers.push(this);
	}
	postMessage(message) {
		this.sent.push(structuredClone(message));
	}
	answer(data) {
		this.onmessage({ data });
	}
	terminate() {
		this.terminated = true;
	}
};

const crash = (message) =>
	Object.assign(new Event("error", { cancelable: true }), { message });

describe("connect", () => {
	it("starts one worker, with the first call", () => {
		assert.equal(workers.length, 0);
		void call("add", 1, 2);
		void call("close");
		assert.equal(workers.length, 1);
		assert.deepEqual(
			workers[0].sent.map(({ name, args }) => [name, args]),
			[
				["add", [1, 2]],
				["close", []],
			],
		);
	});

	it("gives every answer to its call, in any order", async () => {
		const answers = [call("a"), call("b"), call("c")];
		const [worker] = workers;
		const [a, b, c] = worker.sent.map(({ id }) => id);
		worker.answer({ id: 999, result: "whose?" });
		worker.answer({ id: c, result: "third" });
		worker.answer({ id: a, result: undefined });
		worker.answer({ id: b, error: new Error("no idea") });
		assert.equal(await answers[0], undefined);
		await assert.rejects(answers[1], /no idea/);
		assert.equal(await answers[2], "third");
	});

	it("fails what was asked when the worker crashes, then starts anew", async () => {
		const lost = Promise.allSettled([call("a"), call("b")]);
		const event = crash("out of memory");
		workers[0].onerror(event);
		assert.deepEqual(
			(await lost).map((r) => r.reason.message),
			["out of memory", "out of memory"],
		);
		assert.ok(workers[0].terminated && event.defaultPrevented);

		const next = call("a");
		assert.equal(workers.length, 2);
		// What the old one still has to say does not concern the new one.
		workers[0].onerror(crash("again"));
		workers[1].answer({ id: workers[1].sent[0].id, result: "ok" });
		assert.equal(await next, "ok");
	});

	it("fails what was asked when an answer cannot be read", async () => {
		const lost = call("a");
		workers[0].onmessageerror(new Event("messageerror"));
		await assert.rejects(lost, /Worker error/);
	});

	it("fails a call that cannot be sent", async () => {
		await assert.rejects(
			call("a", () => {}),
			/could not be cloned/,
		);
	});
});

describe("serve", () => {
	/** What the worker answers to a call. */
	const answerTo = (functions, name, ...args) =>
		new Promise((resolve) => {
			globalThis.postMessage = (message, options) =>
				resolve(structuredClone(message, options));
			serve(functions);
			globalThis.onmessage({ data: { id: 7, name, args } });
		});

	it("answers with what the function returns, later or at once", async () => {
		const add = (a, b) => a + b;
		const addLater = async (a, b) => a + b;
		for (const name of ["add", "addLater"])
			assert.deepEqual(await answerTo({ add, addLater }, name, 1, 2), {
				id: 7,
				result: 3,
			});
	});

	it("hands columns over instead of copying them", async () => {
		const data = [new Float32Array([1, 2]), new Float32Array([3])];
		const sets = [{ name: "a", data: [{ data: data[0] }] }, { more: data[1] }];
		const { result } = await answerTo({ read: () => sets }, "read");
		assert.deepEqual(result[0].data[0].data, new Float32Array([1, 2]));
		assert.deepEqual(result[1].more, new Float32Array([3]));
		assert.deepEqual(
			data.map((column) => column.length),
			[0, 0],
		);
	});

	it("answers with the error when there is no result", async () => {
		const functions = {
			fail: () => {
				throw new RangeError("too much");
			},
			unsendable: () => () => {},
		};
		const { id, error } = await answerTo(functions, "fail");
		assert.equal(id, 7);
		assert.ok(error instanceof RangeError);
		assert.equal(error.message, "too much");
		const answer = await answerTo(functions, "unsendable");
		assert.match(answer.error.message, /could not be cloned/);
	});
});

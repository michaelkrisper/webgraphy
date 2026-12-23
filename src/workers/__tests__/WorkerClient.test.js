import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";

import { WorkerClient } from "../WorkerClient.js";

/** A worker whose answers the test gives by hand. */
class FakeWorker {
	sent = [];
	terminated = false;
	postMessage(message, transfer) {
		if (message.unsendable) throw new Error("DataCloneError");
		this.sent.push({ ...message, transfer });
	}
	terminate() {
		this.terminated = true;
	}
}

describe("WorkerClient", () => {
	let workers;
	let client;
	const ask = (question, transfer) =>
		client.request((id) => ({ id, ...question }), transfer);

	beforeEach(() => {
		workers = [];
		client = new WorkerClient(
			() => {
				workers.push(new FakeWorker());
				return workers.at(-1);
			},
			(data, resolve, reject) =>
				data.error ? reject(new Error(data.error)) : resolve(data.answer),
		);
	});

	it("starts one worker, with the first request", async () => {
		assert.equal(workers.length, 0);
		const buffer = new ArrayBuffer(1);
		void ask({ q: 1 });
		void ask({ q: 2 }, [buffer]);
		assert.equal(workers.length, 1);
		assert.deepEqual(
			workers[0].sent.map(({ q, transfer }) => [q, transfer]),
			[
				[1, undefined],
				[2, [buffer]],
			],
		);
	});

	it("gives every answer to its question, in any order", async () => {
		const answers = [ask({}), ask({}), ask({})];
		const [worker] = workers;
		const [a, b, c] = worker.sent.map((m) => m.id);
		worker.onmessage({ data: { id: 999, answer: "whose?" } });
		worker.onmessage({ data: { answer: "whose?" } });
		worker.onmessage({ data: { id: c, answer: "third" } });
		worker.onmessage({ data: { id: a, answer: "first" } });
		worker.onmessage({ data: { id: b, error: "no idea" } });
		assert.equal(await answers[0], "first");
		await assert.rejects(answers[1], /no idea/);
		assert.equal(await answers[2], "third");
	});

	it("fails what was asked when the worker crashes, then starts anew", async () => {
		const lost = Promise.allSettled([ask({}), ask({})]);
		workers[0].onerror({ message: "out of memory" });
		assert.deepEqual(
			(await lost).map((r) => r.reason.message),
			["out of memory", "out of memory"],
		);
		assert.ok(workers[0].terminated);

		const next = ask({});
		assert.equal(workers.length, 2);
		workers[1].onmessage({ data: { id: workers[1].sent[0].id, answer: "ok" } });
		assert.equal(await next, "ok");
	});

	it("fails what was asked when an answer cannot be read", async () => {
		const lost = ask({});
		workers[0].onmessageerror();
		await assert.rejects(lost, /Could not read the worker's response/);
	});

	it("fails a request that cannot be sent", async () => {
		await assert.rejects(ask({ unsendable: true }), /DataCloneError/);
	});
});

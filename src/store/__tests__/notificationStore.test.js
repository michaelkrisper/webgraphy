import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";

import {
	DEFAULT_DURATION_MS,
	dismissNotification,
	MAX_NOTIFICATIONS,
	notify,
	notificationStore,
} from "../notificationStore.js";

const list = () => notificationStore.getState().notifications;

describe("notificationStore", () => {
	beforeEach(() => {
		mock.timers.enable({ apis: ["setTimeout", "Date"] });
	});

	afterEach(() => {
		for (const n of list()) dismissNotification(n.id);
		mock.timers.reset();
	});

	it("returns an id and exposes the notification", () => {
		const id = notify({ kind: "info", message: "Hello" });
		assert.partialDeepStrictEqual(list(), [
			{ id, kind: "info", message: "Hello" },
		]);
	});

	it("auto-dismisses info and success after the default duration", () => {
		notify({ kind: "info", message: "a" });
		notify({ kind: "success", message: "b" });
		mock.timers.tick(DEFAULT_DURATION_MS - 1);
		assert.equal(list().length, 2);
		mock.timers.tick(1);
		assert.equal(list().length, 0);
	});

	it("keeps errors until dismissed", () => {
		const id = notify({ kind: "error", message: "boom" });
		mock.timers.tick(60_000);
		assert.equal(list().length, 1);
		dismissNotification(id);
		assert.equal(list().length, 0);
	});

	it("honours an explicit durationMs, including 0 = persist", () => {
		notify({ kind: "error", message: "transient", durationMs: 100 });
		notify({ kind: "info", message: "sticky", durationMs: 0 });
		mock.timers.tick(100);
		assert.deepEqual(
			list().map((n) => n.message),
			["sticky"],
		);
	});

	it("de-duplicates identical consecutive messages and restarts the timer", () => {
		const a = notify({ kind: "info", message: "Saved" });
		mock.timers.tick(DEFAULT_DURATION_MS - 100);
		const b = notify({ kind: "info", message: "Saved" });
		assert.equal(b, a);
		assert.equal(list().length, 1);
		mock.timers.tick(200);
		assert.equal(list().length, 1);
		mock.timers.tick(DEFAULT_DURATION_MS);
		assert.equal(list().length, 0);
	});

	it("does not de-duplicate non-consecutive or differently-kinded messages", () => {
		notify({ kind: "info", message: "x" });
		notify({ kind: "error", message: "x" });
		notify({ kind: "info", message: "x" });
		assert.equal(list().length, 3);
	});

	it("refreshes the action callback on a duplicate", () => {
		const first = mock.fn();
		const second = mock.fn();
		notify({
			kind: "info",
			message: "Deleted",
			action: { label: "Undo", onAction: first },
		});
		notify({
			kind: "info",
			message: "Deleted",
			action: { label: "Undo", onAction: second },
		});
		list()[0].action?.onAction();
		assert.equal(second.mock.callCount(), 1);
		assert.equal(first.mock.callCount(), 0);
	});

	it("caps the stack, dropping the oldest", () => {
		for (let i = 0; i < MAX_NOTIFICATIONS + 2; i++) {
			notify({ kind: "error", message: `e${i}` });
		}
		assert.equal(list().length, MAX_NOTIFICATIONS);
		assert.equal(list()[0].message, "e2");
	});

	it("pause holds the timer and resume restarts it", () => {
		const id = notify({ kind: "info", message: "hover me" });
		const { pause, resume } = notificationStore.getState();
		pause(id);
		mock.timers.tick(DEFAULT_DURATION_MS * 2);
		assert.equal(list().length, 1);
		resume(id);
		mock.timers.tick(DEFAULT_DURATION_MS);
		assert.equal(list().length, 0);
	});

	it("dismiss of an unknown id is a no-op", () => {
		notify({ kind: "error", message: "stay" });
		dismissNotification("nope");
		assert.equal(list().length, 1);
	});
});

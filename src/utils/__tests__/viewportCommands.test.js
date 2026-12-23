import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

import {
	registerViewportCommands,
	runViewportCommand,
} from "../viewportCommands.js";

const commands = () => ({ applyRange: mock.fn(), fitAll: mock.fn() });

describe("viewportCommands", () => {
	it("runs against the registered chart until it unregisters", () => {
		assert.equal(
			runViewportCommand((c) => c.fitAll()),
			false,
		);
		const chart = commands();
		const unregister = registerViewportCommands(chart);
		assert.equal(
			runViewportCommand((c) => c.applyRange("x", "axis-1", { min: 0, max: 1 })),
			true,
		);
		assert.deepEqual(chart.applyRange.mock.calls.at(-1).arguments, [
			"x",
			"axis-1",
			{
				min: 0,
				max: 1,
			},
		]);
		unregister();
		assert.equal(
			runViewportCommand((c) => c.fitAll()),
			false,
		);
		assert.equal(chart.fitAll.mock.callCount(), 0);
	});

	it("ignores a stale unregister after a newer chart registered", () => {
		const unregisterOld = registerViewportCommands(commands());
		const current = commands();
		const unregister = registerViewportCommands(current);
		unregisterOld();
		assert.equal(
			runViewportCommand((c) => c.fitAll()),
			true,
		);
		assert.equal(current.fitAll.mock.callCount(), 1);
		unregister();
	});
});

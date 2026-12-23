import assert from "node:assert/strict";
import { it, mock } from "node:test";
import { secureRandom } from "../random.js";

it("spreads the generator's integers over [0, 1), asking for many at once", () => {
	const generator = mock.method(crypto, "getRandomValues", (values) => {
		values.set([0, 2 ** 31, 2 ** 32 - 1]);
		return values;
	});
	const first = [secureRandom(), secureRandom(), secureRandom()];
	assert.deepEqual(first, [0, 0.5, 1 - 2 ** -32]);
	for (let i = 0; i < 1000; i++) secureRandom();
	assert.equal(generator.mock.callCount(), 1);
	generator.mock.restore();
	for (let i = 0; i < 2000; i++) {
		const value = secureRandom();
		assert.ok(value >= 0 && value < 1);
	}
});

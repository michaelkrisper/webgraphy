import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { resolveLegacyName } from "../formulaFunctions.js";

describe("resolveLegacyName", () => {
	it("should resolve avgN patterns", () => {
		assert.deepEqual(resolveLegacyName("avg5"), {
			canonical: "rolling",
			constArg: 5,
		});
		assert.deepEqual(resolveLegacyName("avg10c"), {
			canonical: "rollingc",
			constArg: 10,
		});
		assert.deepEqual(resolveLegacyName("avg15l"), {
			canonical: "rolling",
			constArg: 15,
		});
		assert.deepEqual(resolveLegacyName("avg20r"), {
			canonical: "rollingr",
			constArg: 20,
		});
	});

	it("should resolve avgN[smhd] patterns", () => {
		// Seconds
		assert.deepEqual(resolveLegacyName("avg30s"), {
			canonical: "rollingtime",
			constArg: 30,
		});
		assert.deepEqual(resolveLegacyName("avg30sc"), {
			canonical: "rollingtimec",
			constArg: 30,
		});
		assert.deepEqual(resolveLegacyName("avg30sr"), {
			canonical: "rollingtimer",
			constArg: 30,
		});

		// Minutes
		assert.deepEqual(resolveLegacyName("avg5m"), {
			canonical: "rollingtime",
			constArg: 300,
		});
		assert.deepEqual(resolveLegacyName("avg5mc"), {
			canonical: "rollingtimec",
			constArg: 300,
		});

		// Hours
		assert.deepEqual(resolveLegacyName("avg2h"), {
			canonical: "rollingtime",
			constArg: 7200,
		});
		assert.deepEqual(resolveLegacyName("avg2hr"), {
			canonical: "rollingtimer",
			constArg: 7200,
		});

		// Days
		assert.deepEqual(resolveLegacyName("avg1d"), {
			canonical: "rollingtime",
			constArg: 86400,
		});
		assert.deepEqual(resolveLegacyName("avg1dc"), {
			canonical: "rollingtimec",
			constArg: 86400,
		});
	});

	it("should resolve avg/sum interval patterns and strip suffixes", () => {
		// avg
		assert.deepEqual(resolveLegacyName("avgday"), { canonical: "avgday" });
		assert.deepEqual(resolveLegacyName("avghour"), { canonical: "avghour" });
		assert.deepEqual(resolveLegacyName("avgminute"), { canonical: "avgminute" });
		assert.deepEqual(resolveLegacyName("avgsecond"), { canonical: "avgsecond" });

		// avg with alignment suffix
		assert.deepEqual(resolveLegacyName("avgdayc"), { canonical: "avgday" });
		assert.deepEqual(resolveLegacyName("avghourr"), { canonical: "avghour" });
		assert.deepEqual(resolveLegacyName("avgminutel"), { canonical: "avgminute" });
		assert.deepEqual(resolveLegacyName("avgsecondc"), { canonical: "avgsecond" });

		// sum
		assert.deepEqual(resolveLegacyName("sumday"), { canonical: "sumday" });
		assert.deepEqual(resolveLegacyName("sumhour"), { canonical: "sumhour" });
		assert.deepEqual(resolveLegacyName("summinute"), { canonical: "summinute" });
		assert.deepEqual(resolveLegacyName("sumsecond"), { canonical: "sumsecond" });

		// sum with alignment suffix
		assert.deepEqual(resolveLegacyName("sumdayc"), { canonical: "sumday" });
		assert.deepEqual(resolveLegacyName("sumhourr"), { canonical: "sumhour" });
		assert.deepEqual(resolveLegacyName("summinutel"), { canonical: "summinute" });
		assert.deepEqual(resolveLegacyName("sumsecondc"), { canonical: "sumsecond" });
	});

	it("should be case-insensitive", () => {
		assert.deepEqual(resolveLegacyName("AVG5"), {
			canonical: "rolling",
			constArg: 5,
		});
		assert.deepEqual(resolveLegacyName("Avg5C"), {
			canonical: "rollingc",
			constArg: 5,
		});
		assert.deepEqual(resolveLegacyName("AVG5M"), {
			canonical: "rollingtime",
			constArg: 300,
		});
		assert.deepEqual(resolveLegacyName("AvgDaY"), { canonical: "avgday" });
		assert.deepEqual(resolveLegacyName("SUMHOURc"), { canonical: "sumhour" });
	});

	it("should return null for unknown patterns", () => {
		assert.equal(resolveLegacyName("unknown"), null);
		assert.equal(resolveLegacyName("avg"), null);
		assert.equal(resolveLegacyName("avgX"), null);
		assert.equal(resolveLegacyName("avg5x"), null); // invalid alignment
		assert.equal(resolveLegacyName("avg5y"), null); // invalid unit
		assert.equal(resolveLegacyName("sum"), null);
		assert.equal(resolveLegacyName("summonth"), null); // unsupported interval
	});
});

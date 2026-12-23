import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { setDisplayLocale } from "../displayFormat.js";
import {
	formatFullDate,
	formatIsoLocal,
	formatPrimaryLabelFromDate,
	generateSecondaryLabels,
	generateTimeTicks,
	getTimeStep,
} from "../time.js";

// Most assertions are the German forms the axis showed while it hard-coded
// de-DE: a German browser must see exactly those. The "in en-US" block checks
// that another locale gets its own forms.
before(() => setDisplayLocale("de-DE"));
after(() => setDisplayLocale("en-US"));

describe("formatFullDate", () => {
	let originalTz;

	before(() => {
		originalTz = process.env.TZ;
		process.env.TZ = "UTC";
	});

	after(() => {
		process.env.TZ = originalTz;
	});

	it("removes fractional seconds if they are zero", () => {
		const ts = 1673784000; // 2023-01-15 12:00:00
		assert.equal(formatFullDate(ts), "15.01.2023, 12:00:00");
	});

	it("keeps fractional seconds if they are non-zero", () => {
		const ts = 1673784000.123;
		assert.equal(formatFullDate(ts), "15.01.2023, 12:00:00,123");
	});

	it("trims trailing zeros from fractional seconds", () => {
		const ts = 1673784000.12;
		assert.equal(formatFullDate(ts), "15.01.2023, 12:00:00,12");
	});

	it("trims all trailing zeros but keeps the first decimal if specified, but here we trim all", () => {
		const ts = 1673784000.1;
		assert.equal(formatFullDate(ts), "15.01.2023, 12:00:00,1");
	});

	it("handles exact zero epoch", () => {
		assert.equal(formatFullDate(0), "01.01.1970, 00:00:00");
	});

	it("handles fractional seconds that resolve to exactly zero after formatting", () => {
		assert.equal(formatFullDate(0.0001), "01.01.1970, 00:00:00");
	});

	it("handles single-digit zero in fractional second (e.g. .01)", () => {
		assert.equal(formatFullDate(0.01), "01.01.1970, 00:00:00,01");
	});

	it("handles two-digit zero in fractional second (e.g. .001)", () => {
		assert.equal(formatFullDate(0.001), "01.01.1970, 00:00:00,001");
	});

	it("handles negative timestamps correctly", () => {
		assert.equal(formatFullDate(-1.5), "31.12.1969, 23:59:58,5");
	});
});

describe("generateTimeTicks", () => {
	it("generates ticks for multi-month steps", () => {
		const ticks = generateTimeTicks(0, 86400 * 180, {
			unit: "month",
			value: 2,
		});
		assert.ok(ticks.length > 0);
	});

	it("generates ticks for multi-year steps", () => {
		const ticks = generateTimeTicks(0, 86400 * 365 * 5, {
			unit: "year",
			value: 2,
		});
		assert.ok(ticks.length > 0);
	});

	it("generates ticks for multiple days aligning to start of month", () => {
		// We use { unit: 'day', value: 2 }, min = 0, max = 86400 * 4
		// Expected to hit line 95 (d.setDate(1))
		const ticks = generateTimeTicks(0, 86400 * 4, { unit: "day", value: 2 });
		assert.ok(ticks.length > 0);
	});

	let originalTz;

	before(() => {
		originalTz = process.env.TZ;
		process.env.TZ = "UTC";
	});

	after(() => {
		process.env.TZ = originalTz;
	});

	it("generates ticks for seconds", () => {
		// We use { unit: 'second', value: 2 }, min = 0, max = 10
		// Expected ticks: -2 (margin), 0, 2, 4, 6, 8, 10, 12 (margin)
		const ticks = generateTimeTicks(0, 10, { unit: "second", value: 2 });
		assert.deepEqual(
			ticks.map((t) => t.timestamp),
			[-2, 0, 2, 4, 6, 8, 10, 12],
		);
		assert.deepEqual(
			ticks.map((t) => t.label),
			[
				"23:59:58",
				"00:00:00",
				"00:00:02",
				"00:00:04",
				"00:00:06",
				"00:00:08",
				"00:00:10",
				"00:00:12",
			],
		);
	});

	it("generates ticks for minutes", () => {
		// We use { unit: 'minute', value: 1 }, min = 0, max = 120 (2 minutes)
		// Expected ticks: -60 (margin), 0, 60, 120, 180 (margin)
		const ticks = generateTimeTicks(0, 120, { unit: "minute", value: 1 });
		assert.deepEqual(
			ticks.map((t) => t.timestamp),
			[-60, 0, 60, 120, 180],
		);
		assert.deepEqual(
			ticks.map((t) => t.label),
			["23:59", "00:00", "00:01", "00:02", "00:03"],
		);
	});

	it("generates ticks for hours", () => {
		// We use { unit: 'hour', value: 1 }, min = 0, max = 7200 (2 hours)
		// Expected ticks: -3600 (margin), 0, 3600, 7200, 10800 (margin)
		const ticks = generateTimeTicks(0, 7200, { unit: "hour", value: 1 });
		assert.deepEqual(
			ticks.map((t) => t.timestamp),
			[-3600, 0, 3600, 7200, 10800],
		);
		assert.deepEqual(
			ticks.map((t) => t.label),
			["23:00", "00:00", "01:00", "02:00", "03:00"],
		);
	});

	it("generates ticks for days", () => {
		// We use { unit: 'day', value: 1 }, min = 0, max = 86400 * 2 (2 days)
		// Expected ticks: -86400 (margin), 0, 86400, 172800, 259200 (margin)
		const ticks = generateTimeTicks(0, 86400 * 2, { unit: "day", value: 1 });
		assert.deepEqual(
			ticks.map((t) => t.timestamp),
			[-86400, 0, 86400, 172800, 259200],
		);
		assert.deepEqual(
			ticks.map((t) => t.label),
			["31.12.", "01.01.", "02.01.", "03.01.", "04.01."],
		);
	});
	it("generates ticks for multiple days (value > 1)", () => {
		const ticks = generateTimeTicks(0, 86400 * 4, { unit: "day", value: 2 });
		assert.deepEqual(
			ticks.map((t) => t.timestamp),
			[-172800, 0, 172800, 345600, 518400],
		);
		assert.deepEqual(
			ticks.map((t) => t.label),
			["30.12.", "01.01.", "03.01.", "05.01.", "07.01."],
		);
	});

	it("generates ticks for weeks", () => {
		// We use { unit: 'week', value: 1 }, min = 0, max = 86400 * 14 (2 weeks)
		// Expected ticks: -864000 (margin), -259200, 345600, 950400, 1555200 (margin)
		const ticks = generateTimeTicks(0, 86400 * 14, { unit: "week", value: 1 });
		assert.deepEqual(
			ticks.map((t) => t.timestamp),
			[-864000, -259200, 345600, 950400, 1555200],
		);
		assert.deepEqual(
			ticks.map((t) => t.label),
			["22.12.", "29.12.", "5.1.", "12.1.", "19.1."],
		);
	});

	it("generates ticks for weeks starting on a Sunday", () => {
		// 1970-01-04 was a Sunday. 3 days after epoch.
		// min = 3 * 86400 = 259200. Max = min + 86400 * 14.
		const min = 259200;
		const max = min + 86400 * 14;
		const ticks = generateTimeTicks(min, max, { unit: "week", value: 1 });
		// The logic aligns to Monday. For Sunday (day 0), it subtracts 6 days to get to Monday.
		assert.ok(ticks.length > 0);
	});

	it("generates ticks for months", () => {
		// We use { unit: 'month', value: 1 }, min = 0, max = 86400 * 60 (~2 months)
		// Expected ticks: -2678400 (margin), 0, 2678400, 5097600, 7776000 (margin)
		const ticks = generateTimeTicks(0, 86400 * 60, { unit: "month", value: 1 });
		assert.deepEqual(
			ticks.map((t) => t.timestamp),
			[-2678400, 0, 2678400, 5097600, 7776000],
		);

		const expectedLabels = [-2678400, 0, 2678400, 5097600, 7776000].map((ts) =>
			new Date(ts * 1000).toLocaleDateString("de-DE", { month: "short" }),
		);
		assert.deepEqual(
			ticks.map((t) => t.label),
			expectedLabels,
		);
	});

	it("generates ticks for years", () => {
		// We use { unit: 'year', value: 1 }, min = 0, max = 86400 * 365 * 2 (2 years)
		// Expected ticks: -31536000 (margin), 0, 31536000, 63072000, 94694400 (margin)
		const ticks = generateTimeTicks(0, 86400 * 365 * 2, {
			unit: "year",
			value: 1,
		});
		assert.deepEqual(
			ticks.map((t) => t.timestamp),
			[-31536000, 0, 31536000, 63072000, 94694400],
		);
		assert.deepEqual(
			ticks.map((t) => t.label),
			["1969", "1970", "1971", "1972", "1973"],
		);
	});

	it("limits the number of ticks to max 501", () => {
		const ticks = generateTimeTicks(0, 10000, { unit: "second", value: 1 });
		assert.equal(ticks.length, 501);
	});
	it("returns empty label for unknown unit", () => {
		const ticks = generateTimeTicks(0, 10, {
			unit: "unknown",
			value: 1,
		});
		assert.equal(ticks[0]?.label, "");
	});
});

describe("getTimeStep", () => {
	it("handles edge cases like 0 or negative values", () => {
		// range 0
		assert.deepEqual(getTimeStep(0, 10), { unit: "second", value: 1 });
		// maxTicks 0 -> idealStep is Infinity
		assert.deepEqual(getTimeStep(100, 0), { unit: "year", value: 100 });
		// negative range -> idealStep is negative
		assert.deepEqual(getTimeStep(-100, 10), { unit: "second", value: 1 });
	});

	it("returns a suitable step in seconds for a small range", () => {
		// range of 60 seconds, max 10 ticks -> ideal step 6s
		// next available in TIME_STEPS is 10s
		assert.deepEqual(getTimeStep(60, 10), { unit: "second", value: 10 });
	});

	it("returns a suitable step in minutes for a medium range", () => {
		// range of 3600 seconds (1 hour), max 10 ticks -> ideal step 360s (6 mins)
		// next available is 10 mins
		assert.deepEqual(getTimeStep(3600, 10), { unit: "minute", value: 10 });
	});

	it("returns a suitable step in hours for a longer range", () => {
		// range of 86400 seconds (1 day), max 10 ticks -> ideal step 8640s (2.4 hours)
		// next available is 3 hours
		assert.deepEqual(getTimeStep(86400, 10), { unit: "hour", value: 3 });
	});

	it("returns a suitable step in days for a multi-day range", () => {
		// range of 7 * 86400 (1 week), max 5 ticks -> ideal step 120960s (1.4 days)
		// next available is 2 days
		assert.deepEqual(getTimeStep(7 * 86400, 5), { unit: "day", value: 2 });
	});

	it("returns a suitable step in weeks/months", () => {
		// range of 30 * 86400 (1 month), max 5 ticks -> ideal step 6 days
		// next available is 1 week
		assert.deepEqual(getTimeStep(30 * 86400, 5), { unit: "week", value: 1 });

		// range of 365 * 86400 (1 year), max 12 ticks -> ideal step ~30.4 days
		// idealStep is 2628000, 1 month is 2592000, so next available is 2 months
		assert.deepEqual(getTimeStep(365 * 86400, 12), { unit: "month", value: 2 });
	});

	it("returns a suitable step in years for a very long range", () => {
		// range of 10 * 365 * 86400 (10 years), max 5 ticks -> ideal step 2 years
		// next available is 2 years
		assert.deepEqual(getTimeStep(10 * 365 * 86400, 5), {
			unit: "year",
			value: 2,
		});
	});

	it("returns the exact step if it matches an available step", () => {
		// range of 100 seconds, max 10 ticks -> ideal step 10s
		assert.deepEqual(getTimeStep(100, 10), { unit: "second", value: 10 });
	});

	it("returns the largest available step if the ideal step exceeds all options", () => {
		// range of 1000 years, max 5 ticks -> ideal step 200 years
		// max step in TIME_STEPS is 100 years
		assert.deepEqual(getTimeStep(1000 * 365 * 86400, 5), {
			unit: "year",
			value: 100,
		});
	});
});

describe("generateSecondaryLabels", () => {
	let originalTz;

	before(() => {
		originalTz = process.env.TZ;
		process.env.TZ = "UTC";
	});

	after(() => {
		process.env.TZ = originalTz;
	});

	it("generates day labels for second/minute/hour units", () => {
		// Range: 2023-01-15 12:00:00 to 2023-01-17 12:00:00
		const min = 1673784000;
		const max = 1673956800;

		const labels = generateSecondaryLabels(min, max, {
			unit: "hour",
			value: 1,
		});

		// Expected labels: 14.01.2023, 15.01.2023, 16.01.2023, 17.01.2023, 18.01.2023
		assert.ok(labels.length > 0);

		// Ensure format is DD.MM.YYYY
		assert.match(labels[0].label, /^\d{2}\.\d{2}\.\d{4}$/);

		// Check exact timestamps (midnight UTC)
		// 14.01.2023 00:00:00 UTC = 1673654400
		assert.equal(labels[0].timestamp, 1673654400);
		assert.equal(labels[1].timestamp, 1673740800);
	});

	it("generates year labels for day/week/month/year units", () => {
		// Range: 2023-01-15 to 2025-01-15
		const min = 1673740800;
		const max = 1736899200;

		const labels = generateSecondaryLabels(min, max, {
			unit: "month",
			value: 1,
		});

		assert.ok(labels.length > 0);

		// Expected labels: 2022, 2023, 2024, 2025, 2026
		assert.deepEqual(
			labels.map((l) => l.label),
			["2022", "2023", "2024", "2025", "2026"],
		);

		// 2022-01-01 00:00:00 UTC = 1640995200
		assert.equal(labels[0].timestamp, 1640995200);
		// 2023-01-01 00:00:00 UTC = 1672531200
		assert.equal(labels[1].timestamp, 1672531200);
	});

	it("generates day labels when unit is second", () => {
		const min = 1673784000;
		const max = 1673870400; // +1 day
		const labels = generateSecondaryLabels(min, max, {
			unit: "second",
			value: 30,
		});
		assert.ok(labels.length > 0);
		assert.match(labels[0].label, /^\d{2}\.\d{2}\.\d{4}$/);
		assert.equal(labels[0].timestamp, 1673654400); // 2023-01-14 (margin)
	});

	it("generates day labels when unit is minute", () => {
		const min = 1673784000;
		const max = 1673870400; // +1 day
		const labels = generateSecondaryLabels(min, max, {
			unit: "minute",
			value: 15,
		});
		assert.ok(labels.length > 0);
		assert.match(labels[0].label, /^\d{2}\.\d{2}\.\d{4}$/);
		assert.equal(labels[0].timestamp, 1673654400); // 2023-01-14 (margin)
	});

	it("generates MM/YYYY month labels when unit is day and there is room", () => {
		const min = 1673740800; // 2023-01-15
		const max = 1705276800; // 2024-01-15
		const labels = generateSecondaryLabels(min, max, { unit: "day", value: 1 });
		assert.ok(labels.length > 0);
		// MM/YYYY format, monthly cadence, one month of margin before min.
		assert.match(labels[0].label, /^\d{2}\/\d{4}$/);
		assert.equal(labels[0].label, "12/2022");
		assert.equal(labels[1].label, "01/2023");
		assert.equal(labels[0].timestamp, 1669852800); // 2022-12-01 UTC
	});

	it("falls back to year labels for day unit when months would be too tight", () => {
		const min = 1673740800; // 2023-01-15
		const max = 1705276800; // 2024-01-15
		// Narrow chart: ~12 months can't fit, so use plain year labels.
		const labels = generateSecondaryLabels(
			min,
			max,
			{ unit: "day", value: 1 },
			200,
		);
		assert.deepEqual(
			labels.map((l) => l.label),
			["2022", "2023", "2024", "2025"],
		);
		assert.equal(labels[0].timestamp, 1640995200); // 2022-01-01
	});

	it("generates MM/YYYY month labels when unit is week and there is room", () => {
		const min = 1673740800; // 2023-01-15
		const max = 1705276800; // 2024-01-15
		const labels = generateSecondaryLabels(min, max, {
			unit: "week",
			value: 2,
		});
		assert.ok(labels.length > 0);
		assert.match(labels[0].label, /^\d{2}\/\d{4}$/);
		assert.equal(labels[0].label, "12/2022");
	});

	it("generates year labels when unit is year", () => {
		const min = 1673740800; // 2023-01-15
		const max = 1705276800; // 2024-01-15
		const labels = generateSecondaryLabels(min, max, {
			unit: "year",
			value: 1,
		});
		assert.ok(labels.length > 0);
		assert.deepEqual(
			labels.map((l) => l.label),
			["2022", "2023", "2024", "2025"],
		);
	});

	it("caps the number of labels to prevent infinite loops (hour unit)", () => {
		const min = 1673784000; // 2023-01-15
		const max = 1673784000 + 200 * 86400; // +200 days

		const labels = generateSecondaryLabels(min, max, {
			unit: "hour",
			value: 1,
		});

		// loop breaks when labels.length > 100, which means length becomes 101
		assert.equal(labels.length, 101);
	});

	it("caps the number of labels to prevent infinite loops (month unit)", () => {
		const min = 1673784000; // 2023
		const max = 1673784000 + 200 * 31536000; // +200 years (approx)

		const labels = generateSecondaryLabels(min, max, {
			unit: "month",
			value: 1,
		});

		assert.equal(labels.length, 101);
	});

	it("caps the number of labels to prevent infinite loops (day unit with fitsMonths)", () => {
		const min = 1673784000; // 2023-01-15
		const max = 1673784000 + 200 * 2592000; // +200 months

		const labels = generateSecondaryLabels(
			min,
			max,
			{
				unit: "day",
				value: 1,
			},
			100000,
		);

		assert.equal(labels.length, 101);
	});
});

describe("labels in en-US", () => {
	let originalTz;
	// ICU puts a narrow no-break space before AM/PM in newer versions.
	const plain = (s) => s.replace(/\s/g, " ");

	before(() => {
		originalTz = process.env.TZ;
		process.env.TZ = "UTC";
		setDisplayLocale("en-US");
	});

	after(() => {
		process.env.TZ = originalTz;
		setDisplayLocale("de-DE");
	});

	it("formats the full date with US order, 12 h clock and a decimal point", () => {
		assert.equal(plain(formatFullDate(1673784000)), "01/15/2023, 12:00:00 PM");
		// The fraction is trimmed although it is not at the end of the string.
		assert.equal(
			plain(formatFullDate(1673784000.12)),
			"01/15/2023, 12:00:00.12 PM",
		);
		assert.equal(plain(formatFullDate(-1.5)), "12/31/1969, 11:59:58.5 PM");
	});

	it("formats primary tick labels per unit", () => {
		const d = new Date(Date.UTC(2023, 0, 5, 14, 30, 15));
		assert.equal(plain(formatPrimaryLabelFromDate(d, "second")), "2:30:15 PM");
		assert.equal(plain(formatPrimaryLabelFromDate(d, "minute")), "2:30 PM");
		assert.equal(plain(formatPrimaryLabelFromDate(d, "hour")), "2:30 PM");
		assert.equal(formatPrimaryLabelFromDate(d, "day"), "01/05");
		assert.equal(formatPrimaryLabelFromDate(d, "week"), "1/5");
		assert.equal(formatPrimaryLabelFromDate(d, "month"), "Jan");
		assert.equal(formatPrimaryLabelFromDate(d, "year"), "2023");
	});

	it("formats secondary day labels", () => {
		const labels = generateSecondaryLabels(1673784000, 1673956800, {
			unit: "hour",
			value: 1,
		});
		assert.equal(labels[1].label, "01/15/2023");
	});
});

describe("formatIsoLocal", () => {
	let originalTz;

	before(() => {
		originalTz = process.env.TZ;
		process.env.TZ = "UTC";
	});

	after(() => {
		process.env.TZ = originalTz;
	});

	it("is the same in every display locale", () => {
		assert.equal(formatIsoLocal(1673784000), "2023-01-15 12:00:00");
		setDisplayLocale("ar-EG");
		assert.equal(formatIsoLocal(1673784000.5), "2023-01-15 12:00:00.5");
		setDisplayLocale("de-DE");
		assert.equal(formatIsoLocal(1673784000.125), "2023-01-15 12:00:00.125");
	});
});

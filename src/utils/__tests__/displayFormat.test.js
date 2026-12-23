import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";

import {
	decimalSeparator,
	displayLocale,
	formatCount,
	formatFixed,
	formatReading,
	formatSignificant,
	lazyDateFormat,
	lazyTimeFormat,
	localizeExponential,
	setDisplayLocale,
} from "../displayFormat.js";

afterEach(() => {
	mock.restoreAll();
	setDisplayLocale("en-US");
});

describe("display locale", () => {
	it("defaults to the runtime's (browser's) locale", () => {
		setDisplayLocale(undefined);
		assert.equal(
			displayLocale(),
			new Intl.NumberFormat().resolvedOptions().locale,
		);
	});

	it("reports the resolved tag of an explicit locale", () => {
		setDisplayLocale("de-DE");
		assert.equal(displayLocale(), "de-DE");
	});

	it("rebuilds cached formatters when the locale changes", () => {
		setDisplayLocale("en-US");
		const date = lazyDateFormat({ month: "short" });
		const d = new Date(2024, 2, 5);
		assert.equal(formatFixed(1.5, 1), "1.5");
		assert.equal(date().format(d), "Mar");
		setDisplayLocale("de-DE");
		assert.equal(formatFixed(1.5, 1), "1,5");
		assert.match(date().format(d), /^Mär/);
	});

	it("pads hours on a 24-hour clock only", () => {
		const time = lazyTimeFormat({ minute: "2-digit" });
		const d = new Date(2024, 2, 5, 9, 5);
		setDisplayLocale("de-DE");
		assert.equal(time().format(d), "09:05");
		setDisplayLocale("en-GB");
		assert.equal(time().format(d), "09:05");
		setDisplayLocale("en-US");
		assert.equal(time().format(d).replace(/\s/g, " "), "9:05 AM");
	});

	it("builds each formatter once, not per call", () => {
		setDisplayLocale("fr-FR");
		const spy = mock.method(Intl, "NumberFormat");
		for (let i = 0; i < 50; i++) {
			formatFixed(i / 3, 2);
			formatSignificant(i * 1.1, 6, { grouping: false });
			formatReading(i / 7);
			formatCount(i * 1000);
		}
		assert.equal(spy.mock.callCount(), 4);
	});
});

describe("number formats", () => {
	it("axis ticks: fixed decimals in the locale, never grouped", () => {
		setDisplayLocale("en-US");
		assert.equal(formatFixed(12345.678, 2), "12345.68");
		assert.equal(formatFixed(-0.5, 0), "-1");
		setDisplayLocale("de-DE");
		assert.equal(formatFixed(12345.678, 2), "12345,68");
		assert.equal(formatFixed(3, 2), "3,00");
	});

	it("significant digits, signed and grouped on request", () => {
		setDisplayLocale("de-DE");
		assert.equal(formatSignificant(1234567.891, 6), "1.234.570");
		assert.equal(formatSignificant(0.00123456789, 6), "0,00123457");
		assert.equal(formatSignificant(2.5, 6, { signed: true }), "+2,5");
		assert.equal(formatSignificant(0, 6, { signed: true }), "0");
		assert.equal(formatSignificant(1234.5, 6, { grouping: false }), "1234,5");
	});

	it("readings keep small values instead of rounding them to 0", () => {
		setDisplayLocale("en-US");
		assert.equal(formatReading(0.000123), "0.000123");
		assert.equal(formatReading(1234567.891), "1,234,568");
		assert.equal(formatReading(0.1 + 0.2), "0.3");
		setDisplayLocale("de-DE");
		assert.equal(formatReading(1234.5), "1.234,5");
		assert.equal(formatReading(1.23456789, 3), "1,23");
	});

	it("counts are grouped", () => {
		setDisplayLocale("en-US");
		assert.equal(formatCount(1234567), "1,234,567");
		setDisplayLocale("de-DE");
		assert.equal(formatCount(1234567), "1.234.567");
	});

	it("exponent strings take the locale's decimal separator", () => {
		setDisplayLocale("en-US");
		assert.equal(decimalSeparator(), ".");
		assert.equal(localizeExponential("1.25e+6"), "1.25e+6");
		setDisplayLocale("de-DE");
		assert.equal(decimalSeparator(), ",");
		assert.equal(localizeExponential("1.25e+6"), "1,25e+6");
		assert.equal(localizeExponential("3e-7"), "3e-7");
	});
});

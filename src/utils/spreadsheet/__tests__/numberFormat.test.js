import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
	BUILTIN_FORMATS,
	dateFormatter,
	formatDuration,
	isoDateText,
} from "../numberFormat.js";

const show = (format, value) => dateFormatter(format, false)?.(value) ?? null;

describe("dateFormatter", () => {
	for (const format of [
		"General",
		"0",
		"#,##0.00",
		"0%",
		"0.00E+00",
		"# ?/?",
		"@",
		'0 "days"',
		"0.0 \\k\\m\\/\\h",
		"[Red]0.00;[Blue]-0.00",
		"[$USD] #,##0",
		"[>100]0;0.0",
		'_-* #,##0.00\\ "€"_-;\\-* #,##0.00\\ "€"_-;_-* "-"??\\ "€"_-;_-@_-',
		'General\\ "s"',
		"",
	])
		it(`${format} is a number`, () => {
			assert.equal(show(format, 1.5), null);
		});

	for (const format of [
		"m/d/yy",
		"yyyy\\-mm\\-dd",
		"dd.mm.yyyy hh:mm",
		"[$-407]dd/ mmmm yyyy;@",
		"[$-F800]dddd\\,\\ mmmm\\ dd\\,\\ yyyy",
		"mmm-yy",
		"mmmm",
		'yyyy"年"m"月"d"日"',
		'[$-411]ge"年"',
	])
		it(`${format} is a date`, () => {
			assert.equal(show(format, 45356.5), "2024-03-05 12:00:00");
			assert.equal(show(format, 45356), "2024-03-05");
		});

	for (const [format, value, text] of [
		["h:mm", 0.5213, "12:30"],
		["hh:mm;@", 0.25, "06:00"],
		["h:mm:ss", 1.5, "12:00:00"],
		["hh:mm:ss.000", 0.5213, "12:30:40.320"],
		["mm:ss", 0.01, "14:24"],
		["ss.00", 0.0001234, "10.66"],
		["[h]:mm", 1.5, "36:00"],
		["[hh]:mm:ss", 0.05, "01:12:00"],
		["[m]:ss", 0.5, "720:00"],
		["[ss].0", 0.00012, "10.4"],
		["h:mm AM/PM", 0, "12:00 AM"],
		["h:mm AM/PM", 0.75, "6:00 PM"],
		["[$-F400]h:mm:ss\\ AM/PM", 0.5, "12:00:00 PM"],
		["h A/P", 0.25, "6 A"],
		['h"h "m"m"_)', 0.5213, "12h 30m "],
		["* h.m", 0.25, "6.0"],
		['[=0]"";[h]:mm', 1.25, "30:00"],
		["[h]:mm", -0.0625, "-1:30"],
		["[h]:mm", -1e-12, "0:00"],
	])
		it(`${format} shows ${value} as ${text}`, () => {
			assert.equal(show(format, value), text);
		});

	it("keeps the number when it is out of the range of dates", () => {
		assert.equal(show("yyyy", 1e12), "1000000000000");
	});

	it("knows the built-in formats", () => {
		assert.equal(show(BUILTIN_FORMATS[14], 45356), "2024-03-05");
		assert.equal(show(BUILTIN_FORMATS[46], 1.5), "36:00:00");
		assert.equal(BUILTIN_FORMATS[4], undefined);
	});
});

describe("isoDateText", () => {
	for (const [text, expected] of [
		["2024-03-05", "2024-03-05"],
		["2024-03-05T00:00:00", "2024-03-05"],
		["2024-03-05T12:30:14.4", "2024-03-05 12:30:14.400"],
		["2024-03-05T12:30Z", "2024-03-05 12:30:00"],
		["12:30:00", "12:30:00"],
		["2024-13-05", "2024-13-05"],
	])
		it(`${text} -> ${expected}`, () => {
			assert.equal(isoDateText(text), expected);
		});
});

it("formats durations beyond a day", () => {
	assert.equal(formatDuration(1.5), "36:00:00");
});

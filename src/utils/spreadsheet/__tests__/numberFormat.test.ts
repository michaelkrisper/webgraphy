import { describe, expect, it } from "vitest";
import {
	BUILTIN_FORMATS,
	dateFormatter,
	formatDuration,
	isoDateText,
} from "../numberFormat.js";

const show = (format: string, value: number) =>
	dateFormatter(format, false)?.(value) ?? null;

describe("dateFormatter", () => {
	it.each([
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
	])("%s is a number", (format) => {
		expect(show(format, 1.5)).toBeNull();
	});

	it.each([
		"m/d/yy",
		"yyyy\\-mm\\-dd",
		"dd.mm.yyyy hh:mm",
		"[$-407]dd/ mmmm yyyy;@",
		"[$-F800]dddd\\,\\ mmmm\\ dd\\,\\ yyyy",
		"mmm-yy",
		"mmmm",
		'yyyy"年"m"月"d"日"',
		'[$-411]ge"年"',
	])("%s is a date", (format) => {
		expect(show(format, 45356.5)).toBe("2024-03-05 12:00:00");
		expect(show(format, 45356)).toBe("2024-03-05");
	});

	it.each([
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
	])("%s shows %d as %s", (format, value, text) => {
		expect(show(format, value)).toBe(text);
	});

	it("keeps the number when it is out of the range of dates", () => {
		expect(show("yyyy", 1e12)).toBe("1000000000000");
	});

	it("knows the built-in formats", () => {
		expect(show(BUILTIN_FORMATS[14], 45356)).toBe("2024-03-05");
		expect(show(BUILTIN_FORMATS[46], 1.5)).toBe("36:00:00");
		expect(BUILTIN_FORMATS[4]).toBeUndefined();
	});
});

describe("isoDateText", () => {
	it.each([
		["2024-03-05", "2024-03-05"],
		["2024-03-05T00:00:00", "2024-03-05"],
		["2024-03-05T12:30:14.4", "2024-03-05 12:30:14.400"],
		["2024-03-05T12:30Z", "2024-03-05 12:30:00"],
		["12:30:00", "12:30:00"],
		["2024-13-05", "2024-13-05"],
	])("%s -> %s", (text, expected) => {
		expect(isoDateText(text)).toBe(expected);
	});
});

it("formats durations beyond a day", () => {
	expect(formatDuration(1.5)).toBe("36:00:00");
});

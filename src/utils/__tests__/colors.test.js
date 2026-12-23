import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { near } from "../../__tests__/assertions.js";

import {
	cssToRgbaWithAlpha,
	hexToRgb,
	hexToRgba,
	hexToRgbaWithAlpha,
	lchToRgb,
	rgbToHex,
	rgbToLch,
} from "../colors.js";

describe("colors", () => {
	describe("rgbToHex", () => {
		it("should correctly convert standard rgb colors", () => {
			assert.equal(rgbToHex(0, 0, 0), "#000000");
			assert.equal(rgbToHex(255, 255, 255), "#ffffff");
			assert.equal(rgbToHex(255, 0, 0), "#ff0000");
			assert.equal(rgbToHex(0, 255, 0), "#00ff00");
			assert.equal(rgbToHex(0, 0, 255), "#0000ff");
		});

		it("should pad single-character hex values with a leading zero", () => {
			assert.equal(rgbToHex(15, 10, 5), "#0f0a05");
			assert.equal(rgbToHex(0, 1, 2), "#000102");
		});

		it("should round floating-point numbers", () => {
			assert.equal(rgbToHex(254.5, 128.2, 63.8), "#ff8040");
		});

		it("should clamp out-of-bounds numbers to 0-255", () => {
			assert.equal(rgbToHex(-10, -100, -1), "#000000");
			assert.equal(rgbToHex(256, 1000, 300), "#ffffff");
			assert.equal(rgbToHex(-Infinity, -Infinity, -Infinity), "#000000");
			assert.equal(rgbToHex(Infinity, Infinity, Infinity), "#ffffff");
		});

		it("should handle invalid types and NaN gracefully", () => {
			assert.equal(rgbToHex(NaN, NaN, NaN), "#000000");
			// @ts-expect-error testing runtime invalid type
			assert.equal(rgbToHex(null, null, null), "#000000");
			// @ts-expect-error testing runtime invalid type
			assert.equal(rgbToHex(undefined, undefined, undefined), "#000000");
			// @ts-expect-error testing runtime invalid type
			assert.equal(rgbToHex({}, [], "string"), "#000000");
		});
	});

	describe("hexToRgb", () => {
		it("should handle empty or whitespace-only strings", () => {
			assert.deepEqual(hexToRgb(""), { r: 0, g: 0, b: 0 });
			assert.deepEqual(hexToRgb("   "), { r: 0, g: 0, b: 0 });
			assert.deepEqual(hexToRgb("\n\t"), { r: 0, g: 0, b: 0 });
		});

		it("should reject hex strings padded with surrounding whitespace", () => {
			// HEX_RE matches the exact hex string, so any surrounding whitespace
			// makes the input invalid and it falls back to black.
			assert.deepEqual(hexToRgb("  #ff0000  "), { r: 0, g: 0, b: 0 });
			assert.deepEqual(hexToRgb(" \n#00ff00\t "), { r: 0, g: 0, b: 0 });
		});

		it("should correctly convert valid hex strings", () => {
			assert.deepEqual(hexToRgb("#000000"), { r: 0, g: 0, b: 0 });
			assert.deepEqual(hexToRgb("#ffffff"), { r: 255, g: 255, b: 255 });
			assert.deepEqual(hexToRgb("#ff0000"), { r: 255, g: 0, b: 0 });
			assert.deepEqual(hexToRgb("#00ff00"), { r: 0, g: 255, b: 0 });
			assert.deepEqual(hexToRgb("#0000ff"), { r: 0, g: 0, b: 255 });

			// Test an arbitrary color
			assert.deepEqual(hexToRgb("#804020"), { r: 128, g: 64, b: 32 });
		});

		it("should handle invalid hex strings safely", () => {
			// Missing #
			assert.deepEqual(hexToRgb("ffffff"), { r: 0, g: 0, b: 0 });
			assert.deepEqual(hexToRgb("invalid"), { r: 0, g: 0, b: 0 });

			// Incorrect length
			assert.deepEqual(hexToRgb("#ffffffff"), { r: 0, g: 0, b: 0 });
			assert.deepEqual(hexToRgb("#zzz"), { r: 0, g: 0, b: 0 });

			// Invalid characters resulting in NaN
			assert.deepEqual(hexToRgb("#zzxxxx"), { r: 0, g: 0, b: 0 });
		});

		it("should expand CSS shorthand hex colors", () => {
			assert.deepEqual(hexToRgb("#fff"), { r: 255, g: 255, b: 255 });
			assert.deepEqual(hexToRgb("#abc"), { r: 170, g: 187, b: 204 });
			// Lengths other than 3 or 6 hex digits are invalid.
			assert.deepEqual(hexToRgb("#1"), { r: 0, g: 0, b: 0 });
			assert.deepEqual(hexToRgb("#0f0a05"), { r: 15, g: 10, b: 5 });
			assert.deepEqual(hexToRgb("#000102"), { r: 0, g: 1, b: 2 });
		});

		it("should accept mixed-case hex digits", () => {
			// Mixed case should parse identically to lowercase
			assert.deepEqual(hexToRgb("#AaBbCc"), hexToRgb("#aabbcc"));
			assert.deepEqual(hexToRgb("#FF0080"), { r: 255, g: 0, b: 128 });
		});

		it("should handle invalid types at runtime", () => {
			// @ts-expect-error testing runtime invalid type
			assert.deepEqual(hexToRgb(null), { r: 0, g: 0, b: 0 });

			// @ts-expect-error testing runtime invalid type
			assert.deepEqual(hexToRgb(undefined), { r: 0, g: 0, b: 0 });

			// @ts-expect-error testing runtime invalid type
			assert.deepEqual(hexToRgb(123), { r: 0, g: 0, b: 0 });

			// @ts-expect-error testing runtime invalid type
			assert.deepEqual(hexToRgb({}), { r: 0, g: 0, b: 0 });
		});
	});

	describe("hexToRgba", () => {
		it("should correctly convert valid hex strings", () => {
			assert.deepEqual(hexToRgba("#000000"), [0, 0, 0]);
			assert.deepEqual(hexToRgba("#ffffff"), [1, 1, 1]);
			assert.deepEqual(hexToRgba("#ff0000"), [1, 0, 0]);
			assert.deepEqual(hexToRgba("#00ff00"), [0, 1, 0]);
			assert.deepEqual(hexToRgba("#0000ff"), [0, 0, 1]);

			// Test some arbitrary colors
			const [r, g, b] = hexToRgba("#804020");
			near(r, 128 / 255, 3);
			near(g, 64 / 255, 3);
			near(b, 32 / 255, 3);
		});

		it("should handle invalid hex strings safely", () => {
			// Missing #
			assert.deepEqual(hexToRgba("ffffff"), [0, 0, 0]);
			assert.deepEqual(hexToRgba("invalid"), [0, 0, 0]);

			// Incorrect length
			assert.deepEqual(hexToRgba("#ffffffff"), [0, 0, 0]);
			assert.deepEqual(hexToRgba("#zzz"), [0, 0, 0]);

			// Invalid characters resulting in NaN
			assert.deepEqual(hexToRgba("#zzxxxx"), [0, 0, 0]);
		});

		it("should handle invalid types at runtime", () => {
			// @ts-expect-error testing runtime invalid type
			assert.deepEqual(hexToRgba(null), [0, 0, 0]);

			// @ts-expect-error testing runtime invalid type
			assert.deepEqual(hexToRgba(undefined), [0, 0, 0]);

			// @ts-expect-error testing runtime invalid type
			assert.deepEqual(hexToRgba(123), [0, 0, 0]);

			// @ts-expect-error testing runtime invalid type
			assert.deepEqual(hexToRgba({}), [0, 0, 0]);
		});
	});

	describe("lchToRgb", () => {
		it("should correctly convert known LCH values to RGB", () => {
			// Black
			assert.deepEqual(lchToRgb(0, 0, 0), { r: 0, g: 0, b: 0 });

			// White
			assert.deepEqual(lchToRgb(100, 0.01, 296.81), { r: 255, g: 255, b: 255 });

			// Red
			const red = lchToRgb(53.23, 104.58, 40.0);
			assert.ok(red.r >= 254);
			assert.ok(red.g <= 1);
			assert.ok(red.b <= 1);

			// Green
			const green = lchToRgb(87.74, 119.78, 136.02);
			assert.ok(green.r <= 1);
			assert.ok(green.g >= 254);
			assert.ok(green.b <= 1);

			// Blue
			const blue = lchToRgb(32.3, 133.82, 306.29);
			assert.ok(blue.r <= 1);
			assert.ok(blue.g <= 1);
			assert.ok(blue.b >= 254);
		});

		it("should be the inverse of rgbToLch for a wide color spectrum", () => {
			for (let r = 0; r <= 255; r += 15) {
				for (let g = 0; g <= 255; g += 15) {
					for (let b = 0; b <= 255; b += 15) {
						const lch = rgbToLch(r, g, b);
						const rgb = lchToRgb(lch.L, lch.C, lch.h);
						assert.ok(Math.abs(rgb.r - r) <= 1);
						assert.ok(Math.abs(rgb.g - g) <= 1);
						assert.ok(Math.abs(rgb.b - b) <= 1);
					}
				}
			}
		});

		it("should clamp output to valid RGB ranges (0-255)", () => {
			// Super high lightness/chroma
			const overblown = lchToRgb(150, 200, 180);
			assert.ok(overblown.r <= 255);
			assert.ok(overblown.g <= 255);
			assert.ok(overblown.b <= 255);
			assert.ok(overblown.r >= 0);
			assert.ok(overblown.g >= 0);
			assert.ok(overblown.b >= 0);

			// Negative lightness
			const negativeLightness = lchToRgb(-50, 50, 90);
			assert.ok(negativeLightness.r >= 0);
			assert.ok(negativeLightness.g >= 0);
			assert.ok(negativeLightness.b >= 0);
			assert.ok(negativeLightness.r <= 255);
			assert.ok(negativeLightness.g <= 255);
			assert.ok(negativeLightness.b <= 255);
		});

		it("should correctly handle linear sRGB conversion for very dark colors", () => {
			const dark = lchToRgb(2.7, 0, 0); // ~ rgb(10, 10, 10)
			near(dark.r, 10, -1);
			near(dark.g, 10, -1);
			near(dark.b, 10, -1);
		});

		it("should wrap hue angles correctly", () => {
			const base = lchToRgb(50, 50, 45);
			const over360 = lchToRgb(50, 50, 405); // 45 + 360
			const negative = lchToRgb(50, 50, -315); // 45 - 360

			assert.deepEqual(over360, base);
			assert.deepEqual(negative, base);
		});

		it("should produce the same grayscale output regardless of hue when chroma is zero", () => {
			const gray0 = lchToRgb(50, 0, 0);
			const gray180 = lchToRgb(50, 0, 180);
			const gray360 = lchToRgb(50, 0, 360);

			assert.deepEqual(gray180, gray0);
			assert.deepEqual(gray360, gray0);
		});
	});

	describe("rgbToLch", () => {
		for (const { r, g, b, expectedL, expectedC, expectedH, name } of [
			{
				r: 0,
				g: 0,
				b: 0,
				expectedL: 0,
				expectedC: 0,
				expectedH: 0,
				name: "black",
			},
			{
				r: 255,
				g: 255,
				b: 255,
				expectedL: 100,
				expectedC: 0,
				expectedH: 0,
				name: "white",
			},
			{
				r: 255,
				g: 0,
				b: 0,
				expectedL: 53.2,
				expectedC: 104.6,
				expectedH: 40.0,
				name: "red",
			},
			{
				r: 0,
				g: 255,
				b: 0,
				expectedL: 87.7,
				expectedC: 119.8,
				expectedH: 136.0,
				name: "green",
			},
			{
				r: 0,
				g: 0,
				b: 255,
				expectedL: 32.3,
				expectedC: 133.8,
				expectedH: 306.3,
				name: "blue",
			},
			{
				r: 0,
				g: 255,
				b: 255,
				expectedL: 91.1,
				expectedC: 50.1,
				expectedH: 196.4,
				name: "cyan",
			},
			{
				r: 255,
				g: 0,
				b: 255,
				expectedL: 60.3,
				expectedC: 115.6,
				expectedH: 328.2,
				name: "magenta",
			},
			{
				r: 255,
				g: 255,
				b: 0,
				expectedL: 97.1,
				expectedC: 96.9,
				expectedH: 102.9,
				name: "yellow",
			},
			{
				r: 128,
				g: 128,
				b: 128,
				expectedL: 53.6,
				expectedC: 0,
				expectedH: 0,
				name: "gray",
			},
			{
				r: 10,
				g: 10,
				b: 10,
				expectedL: 2.7,
				expectedC: 0,
				expectedH: 0,
				name: "very dark color (linear sRGB)",
			},
		])
			it(`should correctly convert ${name}`, () => {
				const { L, C, h } = rgbToLch(r, g, b);
				near(L, expectedL, 1);
				near(C, expectedC, 1);
				if (expectedC > 0 || (r === 0 && g === 0 && b === 0)) {
					// hue is only relevant if chroma > 0, except for black test case specifically checking it to be 0
					near(h, expectedH, 1);
				}
			});

		it("should wrap negative hue values", () => {
			const { h } = rgbToLch(0, 0, 255);
			// Blue produces a negative hue internally before wrap
			assert.ok(h >= 0);
			assert.ok(h < 360);
		});
	});

	describe("hexToRgbaWithAlpha", () => {
		it("appends the alpha to the normalised hex channels", () => {
			assert.deepEqual(hexToRgbaWithAlpha("#FF0000", 0.5), [1, 0, 0, 0.5]);
			assert.deepEqual(hexToRgbaWithAlpha("#00FF00", 0.25), [0, 1, 0, 0.25]);
		});

		it("defaults alpha to 1", () => {
			assert.deepEqual(hexToRgbaWithAlpha("#0000FF"), [0, 0, 1, 1]);
		});

		it("falls back to opaque black for invalid hex, preserving the alpha argument", () => {
			assert.deepEqual(hexToRgbaWithAlpha("not-a-color", 0.7), [0, 0, 0, 0.7]);
		});

		it("supports #rgb shorthand", () => {
			assert.deepEqual(hexToRgbaWithAlpha("#0f0", 0.4), [0, 1, 0, 0.4]);
		});
	});
});

describe("cssToRgbaWithAlpha", () => {
	it("parses hex colors with the given alpha", () => {
		assert.deepEqual(cssToRgbaWithAlpha("#ff0000", 0.5), [1, 0, 0, 0.5]);
	});

	it("parses rgba() colors, preferring their own alpha", () => {
		assert.deepEqual(
			cssToRgbaWithAlpha("rgba(255,255,255,0.93)"),
			[1, 1, 1, 0.93],
		);
	});

	it("parses rgb() colors with the fallback alpha", () => {
		assert.deepEqual(cssToRgbaWithAlpha("rgb(0, 128, 255)", 1), [
			0,
			128 / 255,
			1,
			1,
		]);
	});

	it("falls back to opaque black on unparseable input", () => {
		assert.deepEqual(cssToRgbaWithAlpha("papayawhip"), [0, 0, 0, 1]);
	});
});

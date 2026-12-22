// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { THEMES } from "../../themes";
import { downloadFile, exportToPNG, exportToSVG, formatDate } from "../export";
import { setDisplayLocale } from "../../utils/displayFormat";
import { UNIT_SECONDS } from "../../utils/time";
import type {
	Dataset,
	SeriesConfig,
	XAxisConfig,
	YAxisConfig,
} from "../persistence";

// The woff2 asset URLs are irrelevant here (exportFonts has its own tests).
vi.mock("../exportFontFiles", () => ({ FONT_FILES: {} }));

describe("exportToSVG", () => {
	const mockDatasets: Dataset[] = [
		{
			id: "ds1",
			name: "Dataset 1",
			columns: ["Time", "Value", "OtherValue"],
			rowCount: 3,
			xAxisColumn: "Time",
			xAxisId: "axis-1",
			data: [
				{
					data: new Float32Array([0, 1, 2]),
					bounds: { min: 0, max: 2 },
					isFloat64: false,
					refPoint: 0,
				},
				{
					data: new Float32Array([10, 20, 30]),
					bounds: { min: 10, max: 30 },
					isFloat64: false,
					refPoint: 0,
				},
				{
					data: new Float32Array([100, 200, 300]),
					bounds: { min: 100, max: 300 },
					isFloat64: false,
					refPoint: 0,
				},
			],
		},
	];

	const mockSeries: SeriesConfig[] = [
		{
			id: "s1",
			sourceId: "ds1",
			name: "Series 1",
			yColumn: "Value",
			yAxisId: "y1",
			pointStyle: "circle",
			pointColor: "#ff0000",
			lineStyle: "solid",
			lineColor: "#ff0000",
		},
	];

	const mockYAxes: YAxisConfig[] = [
		{
			id: "y1",
			name: "Y Axis 1",
			min: 0,
			max: 100,
			position: "left",
			color: "#000000",
			showGrid: true,
		},
		{
			id: "y2",
			name: "Y Axis 2",
			min: 0,
			max: 50,
			position: "right",
			color: "#0000ff",
			showGrid: false,
		},
		{
			id: "y3",
			name: "Y Axis 3",
			min: 0,
			max: 10,
			position: "left",
			color: "#00ff00",
			showGrid: false,
		},
	];

	const mockXAxes: XAxisConfig[] = [
		{
			id: "axis-1",
			name: "X Axis 1",
			min: 0,
			max: 10,
			showGrid: true,
			xMode: "numeric",
		},
	];

	it("should generate valid SVG string", () => {
		const svg = exportToSVG(
			mockDatasets,
			mockSeries,
			mockXAxes,
			mockYAxes,
			800,
			600,
			THEMES.light,
		);
		expect(svg).toContain('<svg width="800" height="600"');
		expect(svg).toContain("Time");
		expect(svg).toContain("Series 1");
	});

	it("titles a y axis by its custom title instead of its series", () => {
		const svg = exportToSVG(
			mockDatasets,
			mockSeries,
			mockXAxes,
			mockYAxes.map((a) => (a.id === "y1" ? { ...a, title: "Flow <l/s>" } : a)),
			800,
			600,
			THEMES.light,
		);
		expect(svg).toContain('<tspan fill="#ff0000">Flow &lt;l/s&gt;</tspan>');
		expect(svg).not.toContain(">Series 1</tspan>");
	});

	it("should escape HTML in theme properties to prevent XSS", () => {
		const maliciousTheme = {
			...THEMES.light,
			fontFamily: '"><script>alert("XSS")</script>',
			plotBg: '"><script>alert("XSS2")</script>',
		};
		const svg = exportToSVG(
			mockDatasets,
			mockSeries,
			mockXAxes,
			mockYAxes,
			800,
			600,
			maliciousTheme,
		);
		expect(svg).not.toContain("<script>");
		expect(svg).toContain(
			"&quot;&gt;&lt;script&gt;alert(&quot;XSS&quot;)&lt;/script&gt;",
		);
	});

	it("should handle multiple left and right axes", () => {
		const multiLeftSeries: SeriesConfig[] = [
			{
				id: "s1",
				sourceId: "ds1",
				name: "Series 1",
				yColumn: "Value",
				yAxisId: "y1",
				pointStyle: "circle",
				pointColor: "#ff0000",
				lineStyle: "solid",
				lineColor: "#ff0000",
			},
			{
				id: "s2",
				sourceId: "ds1",
				name: "Series 2",
				yColumn: "OtherValue",
				yAxisId: "y3",
				pointStyle: "circle",
				pointColor: "#00ff00",
				lineStyle: "solid",
				lineColor: "#00ff00",
			},
			{
				id: "s3",
				sourceId: "ds1",
				name: "Series 3",
				yColumn: "OtherValue",
				yAxisId: "y2",
				pointStyle: "circle",
				pointColor: "#0000ff",
				lineStyle: "solid",
				lineColor: "#0000ff",
			},
		];
		const svg = exportToSVG(
			mockDatasets,
			multiLeftSeries,
			mockXAxes,
			mockYAxes,
			800,
			600,
			THEMES.light,
		);
		expect(svg).toContain("Series 1");
		expect(svg).toContain("Series 2");
		expect(svg).toContain("Series 3");
	});

	it("should handle missing dataset or axis", () => {
		const seriesMissingDS: SeriesConfig[] = [
			{
				id: "s1",
				sourceId: "missing",
				name: "Series 1",
				yColumn: "Value",
				yAxisId: "y1",
				pointStyle: "circle",
				pointColor: "#ff0000",
				lineStyle: "solid",
				lineColor: "#ff0000",
			},
		];
		const svgMissingDS = exportToSVG(
			mockDatasets,
			seriesMissingDS,
			mockXAxes,
			mockYAxes,
			800,
			600,
			THEMES.light,
		);
		expect(svgMissingDS).not.toContain('<path d="M');

		const seriesMissingAxis: SeriesConfig[] = [
			{
				id: "s1",
				sourceId: "ds1",
				name: "Series 1",
				yColumn: "Value",
				yAxisId: "missing",
				pointStyle: "circle",
				pointColor: "#ff0000",
				lineStyle: "solid",
				lineColor: "#ff0000",
			},
		];
		const svgMissingAxis = exportToSVG(
			mockDatasets,
			seriesMissingAxis,
			mockXAxes,
			mockYAxes,
			800,
			600,
			THEMES.light,
		);
		expect(svgMissingAxis).not.toContain('<path d="M');
	});

	it("should handle missing columns", () => {
		const datasetsMissingCol: Dataset[] = [
			{
				...mockDatasets[0],
				xAxisColumn: "MissingX",
			},
		];
		const svgMissingCol = exportToSVG(
			datasetsMissingCol,
			mockSeries,
			mockXAxes,
			mockYAxes,
			800,
			600,
			THEMES.light,
		);
		expect(svgMissingCol).not.toContain('<path d="M');

		const seriesMissingYCol: SeriesConfig[] = [
			{
				id: "s1",
				sourceId: "ds1",
				name: "Series 1",
				yColumn: "MissingY",
				yAxisId: "y1",
				pointStyle: "circle",
				pointColor: "#ff0000",
				lineStyle: "solid",
				lineColor: "#ff0000",
			},
		];
		const svgMissingYCol = exportToSVG(
			mockDatasets,
			seriesMissingYCol,
			mockXAxes,
			mockYAxes,
			800,
			600,
			THEMES.light,
		);
		expect(svgMissingYCol).not.toContain('<path d="M');
	});

	it("should resolve columns with prefixes", () => {
		const datasetsWithPrefix: Dataset[] = [
			{
				id: "ds1",
				name: "Dataset 1",
				columns: ["A: Time", "A: Value"],
				rowCount: 3,
				xAxisColumn: "A: Time",
				xAxisId: "axis-1",
				data: [
					{
						data: new Float32Array([0, 1, 2]),
						bounds: { min: 0, max: 2 },
						isFloat64: false,
						refPoint: 0,
					},
					{
						data: new Float32Array([10, 20, 30]),
						bounds: { min: 10, max: 30 },
						isFloat64: false,
						refPoint: 0,
					},
				],
			},
		];
		const svg = exportToSVG(
			datasetsWithPrefix,
			mockSeries,
			mockXAxes,
			mockYAxes,
			800,
			600,
			THEMES.light,
		);
		expect(svg).toContain('<path d="M');
	});

	it("should handle different point styles", () => {
		const seriesSquare: SeriesConfig[] = [
			{
				id: "s1",
				sourceId: "ds1",
				name: "Series 1",
				yColumn: "Value",
				yAxisId: "y1",
				pointStyle: "square",
				pointColor: "#ff0000",
				lineStyle: "solid",
				lineColor: "#ff0000",
			},
		];
		const svgSquare = exportToSVG(
			mockDatasets,
			seriesSquare,
			mockXAxes,
			mockYAxes,
			800,
			600,
			THEMES.light,
		);
		expect(svgSquare).toContain('<rect x="');

		const seriesCross: SeriesConfig[] = [
			{
				id: "s1",
				sourceId: "ds1",
				name: "Series 1",
				yColumn: "Value",
				yAxisId: "y1",
				pointStyle: "cross",
				pointColor: "#ff0000",
				lineStyle: "solid",
				lineColor: "#ff0000",
			},
		];
		const svgCross = exportToSVG(
			mockDatasets,
			seriesCross,
			mockXAxes,
			mockYAxes,
			800,
			600,
			THEMES.light,
		);
		expect(svgCross).toContain('<path d="M');
	});

	it("should handle different line styles", () => {
		const seriesDashed: SeriesConfig[] = [
			{
				id: "s1",
				sourceId: "ds1",
				name: "Series 1",
				yColumn: "Value",
				yAxisId: "y1",
				pointStyle: "none",
				pointColor: "#ff0000",
				lineStyle: "dashed",
				lineColor: "#ff0000",
			},
		];
		const svgDashed = exportToSVG(
			mockDatasets,
			seriesDashed,
			mockXAxes,
			mockYAxes,
			800,
			600,
			THEMES.light,
		);
		expect(svgDashed).toContain('stroke-dasharray="8,6"');

		const seriesDotted: SeriesConfig[] = [
			{
				id: "s1",
				sourceId: "ds1",
				name: "Series 1",
				yColumn: "Value",
				yAxisId: "y1",
				pointStyle: "none",
				pointColor: "#ff0000",
				lineStyle: "dotted",
				lineColor: "#ff0000",
			},
		];
		const svgDotted = exportToSVG(
			mockDatasets,
			seriesDotted,
			mockXAxes,
			mockYAxes,
			800,
			600,
			THEMES.light,
		);
		expect(svgDotted).toContain('stroke-dasharray="2,4"');
	});

	it("draws a series line at its width, dashes scaled along", () => {
		const svgOf = (overrides: Partial<SeriesConfig>) =>
			exportToSVG(
				mockDatasets,
				[{ ...mockSeries[0], pointStyle: "none", ...overrides }],
				mockXAxes,
				mockYAxes,
				800,
				600,
				THEMES.light,
			);
		const pathOf = (svg: string) => svg.match(/<path d="M[^>]*>/)?.[0];

		expect(pathOf(svgOf({}))).toContain('stroke-width="1"');
		expect(pathOf(svgOf({ lineWidth: 2.5 }))).toContain('stroke-width="2.5"');
		const dashed = pathOf(svgOf({ lineStyle: "dashed", lineWidth: 3 }));
		expect(dashed).toContain('stroke-width="3"');
		expect(dashed).toContain('stroke-dasharray="24,18"');
		// Thinner than the default keeps the default pattern.
		expect(pathOf(svgOf({ lineStyle: "dotted", lineWidth: 0.5 }))).toContain(
			'stroke-dasharray="2,4"',
		);
	});

	it("should format date x-axis", () => {
		const mockXAxesDate: XAxisConfig[] = [
			{
				id: "axis-1",
				name: "X Axis 1",
				min: 1672531200,
				max: 1672617600,
				showGrid: true,
				xMode: "date",
			},
		];
		const svgDate = exportToSVG(
			mockDatasets,
			mockSeries,
			mockXAxesDate,
			mockYAxes,
			800,
			600,
			THEMES.light,
		);
		expect(svgDate).toContain("Time");
	});
});

interface MockCtx {
	scale: ReturnType<typeof vi.fn>;
	fillRect: ReturnType<typeof vi.fn>;
	drawImage: ReturnType<typeof vi.fn>;
	fillStyle: string;
}
interface MockCanvas {
	getContext: ReturnType<typeof vi.fn>;
	width: number;
	height: number;
	toDataURL: ReturnType<typeof vi.fn>;
}

describe("exportToPNG", () => {
	let mockCanvas: MockCanvas;
	let mockCtx: MockCtx;

	beforeEach(() => {
		mockCtx = {
			scale: vi.fn(),
			fillRect: vi.fn(),
			drawImage: vi.fn(),
			fillStyle: "",
		};
		mockCanvas = {
			getContext: vi.fn(() => mockCtx),
			width: 0,
			height: 0,
			toDataURL: vi.fn(() => "data:image/png;base64,mock"),
		};
		vi.stubGlobal("document", {
			createElement: vi.fn((tag) => {
				if (tag === "canvas") return mockCanvas;
				if (tag === "a") return { href: "", download: "", click: vi.fn() };
				return {};
			}),
		});

		// Mock Image to invoke onload immediately
		class MockImage {
			onload: (() => void) | null = null;
			set src(_val: string) {
				if (this.onload) setTimeout(this.onload, 0);
			}
		}
		vi.stubGlobal("Image", MockImage);
		vi.stubGlobal("URL", {
			createObjectURL: vi.fn(() => "blob:mock"),
			revokeObjectURL: vi.fn(),
		});
		class MockBlob {
			constructor(
				public content: unknown[],
				public options: Record<string, string>,
			) {}
		}
		vi.stubGlobal("Blob", MockBlob);
	});

	afterEach(() => {
		vi.unstubAllGlobals();
		vi.clearAllMocks();
	});

	it("should generate PNG data URL", async () => {
		const mockDatasets: Dataset[] = [];
		const mockSeries: SeriesConfig[] = [];
		const mockXAxes: XAxisConfig[] = [];
		const mockYAxes: YAxisConfig[] = [];

		const result = await exportToPNG(
			mockDatasets,
			mockSeries,
			mockXAxes,
			mockYAxes,
			800,
			600,
			THEMES.light,
		);
		expect(result).toBe("data:image/png;base64,mock");
		expect(mockCanvas.getContext).toHaveBeenCalledWith("2d");
		expect(mockCtx.drawImage).toHaveBeenCalled();
		expect(URL.revokeObjectURL).toHaveBeenCalled();
	});

	it("should reject if getContext returns null", async () => {
		mockCanvas.getContext = vi.fn(() => null);
		await expect(
			exportToPNG([], [], [], [], 800, 600, THEMES.light),
		).rejects.toThrow("Could not get 2D context");
	});

	it("should reject if image fails to load", async () => {
		class MockImageError {
			onerror: (() => void) | null = null;
			set src(_val: string) {
				if (this.onerror) setTimeout(this.onerror, 0);
			}
		}
		vi.stubGlobal("Image", MockImageError);

		await expect(
			exportToPNG([], [], [], [], 800, 600, THEMES.light),
		).rejects.toThrow("Failed to load SVG into image for PNG export");
		expect(URL.revokeObjectURL).toHaveBeenCalled();
	});
});

describe("downloadFile", () => {
	const mockClick = vi.fn();

	beforeEach(() => {
		const mockAnchor = { href: "", download: "", click: mockClick };
		const documentMock = {
			createElement: vi.fn().mockReturnValue(mockAnchor),
		};
		vi.stubGlobal("document", documentMock);
		// We still need the original URL class to validate the URL syntax in the new logic
		const OriginalURL = global.URL;
		class MockURL extends OriginalURL {}
		MockURL.createObjectURL = vi.fn(() => "blob:mock-url");
		MockURL.revokeObjectURL = vi.fn();
		vi.stubGlobal("URL", MockURL);
		class MockBlob {
			constructor(
				public content: unknown[],
				public options: Record<string, string>,
			) {}
		}
		vi.stubGlobal("Blob", MockBlob);
		vi.useFakeTimers();
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
		vi.clearAllMocks();
	});

	it("should handle data URLs correctly", () => {
		const content =
			"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";
		downloadFile(content, "test.png", "image/png");

		const mockedCreate = document.createElement as unknown as ReturnType<
			typeof vi.fn
		>;
		expect(mockedCreate).toHaveBeenCalledWith("a");
		const a = mockedCreate("a") as {
			href: string;
			download: string;
			click: () => void;
		};
		expect(URL.createObjectURL).toHaveBeenCalled();
		expect(a.href).toBe("blob:mock-url");
		expect(a.download).toBe("test.png");
		expect(mockClick).toHaveBeenCalled();

		expect(URL.revokeObjectURL).not.toHaveBeenCalled();

		vi.runAllTimers();

		expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:mock-url");
	});

	it("should throw an error for unsafe data URLs", () => {
		const content = "data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTs8L3NjcmlwdD4=";
		expect(() => downloadFile(content, "test.html", "text/html")).toThrow(
			"Unsafe data URL scheme detected",
		);
	});

	/** The bytes handed to the Blob for the most recent download. */
	const lastBlobBytes = (): Uint8Array => {
		const created = (
			URL.createObjectURL as unknown as ReturnType<typeof vi.fn>
		).mock.calls.at(-1)?.[0] as { content: unknown[] };
		return created.content[0] as Uint8Array;
	};

	it("encodes a percent-escaped data URL as UTF-8", () => {
		// decodeURIComponent turns the escapes back into text, so the bytes have
		// to be re-encoded. Reading char codes instead would emit Latin-1 here.
		const text = "Grüße";
		downloadFile(
			`data:application/json,${encodeURIComponent(text)}`,
			"test.json",
			"application/json",
		);

		const bytes = lastBlobBytes();
		expect(new TextDecoder().decode(bytes)).toBe(text);
		// "ü" is two bytes in UTF-8 and one in Latin-1; the length pins which.
		expect(bytes.length).toBe(new TextEncoder().encode(text).length);
	});

	it("keeps characters above U+00FF intact in a data URL", () => {
		// A char-code loop truncates these to a single byte, silently corrupting
		// the file rather than failing.
		const text = "温度 → 25°C";
		downloadFile(
			`data:application/json,${encodeURIComponent(text)}`,
			"test.json",
			"application/json",
		);

		expect(new TextDecoder().decode(lastBlobBytes())).toBe(text);
	});

	it("still reads base64 data URLs as raw bytes", () => {
		// The binary path must not be re-encoded: atob already yields bytes.
		const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff]);
		const base64 = btoa(String.fromCharCode(...bytes));
		downloadFile(`data:image/png;base64,${base64}`, "test.png", "image/png");

		expect(Array.from(lastBlobBytes())).toEqual(Array.from(bytes));
	});

	it("should throw an error if atob fails on invalid base64 data", () => {
		expect(() =>
			downloadFile(
				"data:image/png;base64,invalid!base64",
				"test.png",
				"image/png",
			),
		).toThrow("Unsafe data URL scheme detected");
	});

	it("should throw an error if decodeURIComponent fails on invalid data", () => {
		expect(() =>
			downloadFile("data:text/plain,%E0%A4%A", "test.txt", "text/plain"),
		).toThrow("Unsafe data URL scheme detected");
	});

	it("should throw an error for implicit text/plain data URLs", () => {
		expect(() => downloadFile("data:,1234", "test.html", "text/html")).toThrow(
			"Unsafe data URL scheme detected",
		);
	});

	it("should throw an error for unsafe MIME types (svg/xml/html)", () => {
		expect(() =>
			downloadFile(
				"data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=",
				"test.svg",
				"image/svg+xml",
			),
		).toThrow("Unsafe data URL scheme detected");
		expect(() =>
			downloadFile(
				"data:application/xhtml+xml;base64,PGh0bWw+PC9odG1sPg==",
				"test.html",
				"application/xhtml+xml",
			),
		).toThrow("Unsafe data URL scheme detected");
		expect(() =>
			downloadFile(
				"data:image/SVG+XML;base64,PHN2Zz48L3N2Zz4=",
				"test.svg",
				"image/SVG+XML",
			),
		).toThrow("Unsafe data URL scheme detected");
	});

	it("should throw an error for empty data URLs", () => {
		expect(() => downloadFile("data:", "test.html", "text/html")).toThrow(
			"Unsafe data URL scheme detected",
		);
	});

	it("should throw an error for malformed data URLs", () => {
		expect(() =>
			downloadFile("data:image/png", "test.html", "text/html"),
		).toThrow("Unsafe data URL scheme detected");
	});

	it("should throw an error and preserve cause if URL.createObjectURL fails", () => {
		const mockError = new Error("Mock creation error");
		vi.spyOn(URL, "createObjectURL").mockImplementationOnce(() => {
			throw mockError;
		});

		expect.hasAssertions();
		try {
			downloadFile(
				"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
				"test.png",
				"image/png",
			);
		} catch (error) {
			expect(error).toBeInstanceOf(Error);
			expect((error as Error).message).toBe("Unsafe data URL scheme detected");
			expect((error as Error).cause).toBe(mockError);
		}
	});

	it("should handle normal strings using Blob correctly", () => {
		downloadFile("Hello, world!", "test.txt", "text/plain");

		const mockedCreate = document.createElement as unknown as ReturnType<
			typeof vi.fn
		>;
		expect(mockedCreate).toHaveBeenCalledWith("a");
		expect(URL.createObjectURL).toHaveBeenCalled();
		const a = mockedCreate("a") as {
			href: string;
			download: string;
			click: () => void;
		};
		expect(a.href).toBe("blob:mock-url");
		expect(a.download).toBe("test.txt");
		expect(mockClick).toHaveBeenCalled();

		expect(URL.revokeObjectURL).not.toHaveBeenCalled();

		vi.runAllTimers();

		expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:mock-url");
	});
});

describe("formatDate", () => {
	// Like the on-screen axis: the display locale's forms ("15.1." in German).
	afterEach(() => setDisplayLocale("en-US"));
	const plain = (s: string) => s.replace(/\s/g, " ");

	it(`formats correctly for daily steps (>= ${UNIT_SECONDS.day})`, () => {
		const date = new Date(2023, 0, 15, 12, 0, 0);
		const val = Math.floor(date.getTime() / 1000);
		expect(formatDate(val, UNIT_SECONDS.day)).toBe("1/15");
		setDisplayLocale("de-DE");
		expect(formatDate(val, UNIT_SECONDS.day)).toBe("15.1.");
		expect(formatDate(val, 25 * UNIT_SECONDS.hour)).toBe("15.1.");
	});

	it(`formats correctly for hourly steps (>= ${UNIT_SECONDS.hour} but < ${UNIT_SECONDS.day})`, () => {
		const date = new Date(2023, 0, 15, 9, 0, 0);
		const val = Math.floor(date.getTime() / 1000);
		expect(plain(formatDate(val, UNIT_SECONDS.hour))).toBe("9:00 AM");
		setDisplayLocale("de-DE");
		expect(formatDate(val, UNIT_SECONDS.hour)).toBe("09:00");
		expect(formatDate(val, 2 * UNIT_SECONDS.hour)).toBe("09:00");
	});

	it(`formats correctly for minute steps (< ${UNIT_SECONDS.hour})`, () => {
		const date1 = new Date(2023, 0, 15, 9, 5, 0);
		const val1 = Math.floor(date1.getTime() / 1000);
		const date2 = new Date(2023, 0, 15, 14, 30, 0);
		const val2 = Math.floor(date2.getTime() / 1000);
		expect(plain(formatDate(val2, UNIT_SECONDS.second))).toBe("2:30 PM");
		setDisplayLocale("de-DE");
		expect(formatDate(val1, UNIT_SECONDS.minute)).toBe("09:05");
		expect(formatDate(val2, UNIT_SECONDS.second)).toBe("14:30");
	});
});

describe("exportToSVG edge cases", () => {
	it("should handle negative width and height gracefully", () => {
		const datasets: Dataset[] = [];
		const series: SeriesConfig[] = [];
		const xAxes: XAxisConfig[] = [];
		const yAxes: YAxisConfig[] = [];
		const svg = exportToSVG(
			datasets,
			series,
			xAxes,
			yAxes,
			-100,
			-100,
			THEMES.light,
		);
		expect(svg).toContain('<svg width="-100" height="-100"');
	});

	it("should handle zero width and height gracefully", () => {
		const datasets: Dataset[] = [];
		const series: SeriesConfig[] = [];
		const xAxes: XAxisConfig[] = [];
		const yAxes: YAxisConfig[] = [];
		const svg = exportToSVG(datasets, series, xAxes, yAxes, 0, 0, THEMES.light);
		expect(svg).toContain('<svg width="0" height="0"');
	});
});

describe("exportToSVG log axes", () => {
	const ds: Dataset = {
		id: "ds1",
		name: "D",
		columns: ["X", "Y"],
		rowCount: 4,
		xAxisColumn: "X",
		xAxisId: "axis-1",
		data: [
			{
				data: new Float32Array([1, 10, 100, 1000]),
				bounds: { min: 1, max: 1000 },
				isFloat64: false,
				refPoint: 0,
			},
			{
				data: new Float32Array([0.01, -5, 1, 100]),
				bounds: { min: -5, max: 100 },
				isFloat64: false,
				refPoint: 0,
			},
		],
	};
	const series: SeriesConfig[] = [
		{
			id: "s1",
			sourceId: "ds1",
			name: "S",
			yColumn: "Y",
			yAxisId: "y1",
			pointStyle: "circle",
			pointColor: "#ff0000",
			lineStyle: "solid",
			lineColor: "#ff0000",
		},
	];
	const xAxes: XAxisConfig[] = [
		{
			id: "axis-1",
			name: "X",
			min: 1,
			max: 1000,
			showGrid: true,
			xMode: "numeric",
			scale: "log",
		},
	];
	const yAxes: YAxisConfig[] = [
		{
			id: "y1",
			name: "Y",
			min: 0.001,
			max: 1e5,
			position: "left",
			color: "#000",
			showGrid: true,
			scale: "log",
		},
	];
	const svg = exportToSVG([ds], series, xAxes, yAxes, 800, 600, THEMES.light);

	it("labels decades like the plot", () => {
		expect(svg).toContain(">0.001</text>");
		expect(svg).toContain(">1000</text>");
		expect(svg).toContain(">10⁴</text>");
		expect(svg).toContain(">10⁵</text>");
	});

	it("draws lighter minor grid lines", () => {
		expect(svg).toContain('stroke-opacity="0.4"');
	});

	it("places points on the log scale and drops values it cannot place", () => {
		const circles = [...svg.matchAll(/<circle cx="([^"]+)" cy="([^"]+)"/g)].map(
			(m) => [Number(m[1]), Number(m[2])],
		);
		// -5 has no log position: three of four points remain.
		expect(circles).toHaveLength(3);
		expect(circles.flat().every(Number.isFinite)).toBe(true);
		// x = 1, 100, 1000 sit at 0, 2/3 and 3/3 of the x span.
		const [a, b, c] = circles.map((p) => p[0]);
		expect((b - a) / (c - a)).toBeCloseTo(2 / 3);
		// The path breaks at the gap: two subpaths.
		const path = svg.match(/<path d="([^"]+)" fill="none"/)?.[1] ?? "";
		expect(path.match(/M/g)).toHaveLength(2);
		expect(path).not.toContain("NaN");
	});
});

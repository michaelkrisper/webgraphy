import { fireEvent, render, screen } from "@testing-library/react";
import { axe } from "vitest-axe";
import { describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom";
import { THEMES } from "../../../themes";
import { ImportSettingsDialog } from "../ImportSettingsDialog";
import * as jsonUtils from "../../../utils/json";
import { AXE_TIMEOUT_MS } from "../../../__tests__/axeTimeout";

const theme = THEMES.light;

describe("ImportSettingsDialog", () => {
	it("handles invalid JSON gracefully", () => {
		const invalidJson = '{"broken": json';
		const onConfirm = vi.fn();
		const onCancel = vi.fn();

		// Mock console.error if needed, though secureJSONParse might throw directly handled by catch block.
		// ImportSettingsDialog's catch block doesn't log to console based on my investigation, it just returns empty arrays.

		render(
			<ImportSettingsDialog
				fileName="test.json"
				fileContent={invalidJson}
				fileType="json"
				onConfirm={onConfirm}
				onCancel={onCancel}
				theme={theme}
			/>,
		);

		// Verify it renders the filename
		expect(screen.getByText("test.json")).toBeDefined();

		// Verify it doesn't crash and renders the fallback empty table headers
		// When error occurs, previewData.headers is [] and previewData.rows is []
		// so no column configurations are rendered (no inputs with role column header)
		const inputs = screen.queryAllByRole("textbox", {
			name: /Column .* name/i,
		});
		expect(inputs).toHaveLength(0);
	});

	it("handles unexpected errors during JSON preview generation via mocking", () => {
		const validJson = '[{"valid": "json"}]';
		const onConfirm = vi.fn();
		const onCancel = vi.fn();

		const spy = vi.spyOn(jsonUtils, "secureJSONParse").mockImplementation(() => {
			throw new Error("Mocked unexpected error");
		});

		render(
			<ImportSettingsDialog
				fileName="mocked.json"
				fileContent={validJson}
				fileType="json"
				onConfirm={onConfirm}
				onCancel={onCancel}
				theme={theme}
			/>,
		);

		expect(screen.getByText("mocked.json")).toBeDefined();

		const inputs = screen.queryAllByRole("textbox", {
			name: /Column .* name/i,
		});
		expect(inputs).toHaveLength(0);

		spy.mockRestore();
	});

	it("updates headers and preview when startRow changes", async () => {
		const csvContent = "Comment Line\nHeader1,Header2\nData1,Data2";
		const onConfirm = vi.fn();
		const onCancel = vi.fn();

		render(
			<ImportSettingsDialog
				fileName="test.csv"
				fileContent={csvContent}
				fileType="csv"
				onConfirm={onConfirm}
				onCancel={onCancel}
				theme={theme}
			/>,
		);

		// Initial state: startRow=1, headers: "Comment Line"
		expect(screen.getByText("Comment Line")).toBeInTheDocument();

		// Change startRow to 2
		const startRowInput = screen.getByLabelText(/Header Row/i);
		fireEvent.change(startRowInput, { target: { value: "2" } });

		// The preview re-parses once typing pauses, not per keystroke.
		expect(screen.getByText("Comment Line")).toBeInTheDocument();
		await screen.findByText("Header2");

		// New state: startRow=2, headers: lines[1] split by "," -> ["Header1", "Header2"]
		expect(screen.getByText("Header1")).toBeInTheDocument();
		expect(screen.getByText("Header2")).toBeInTheDocument();
		expect(screen.getByText("Data1")).toBeInTheDocument();
		expect(screen.getByText("Data2")).toBeInTheDocument();
	});

	describe("Header Row field shows the row in use", () => {
		const renderCsv = () => {
			render(
				<ImportSettingsDialog
					fileName="test.csv"
					fileContent={"Comment Line\nHeader1,Header2\nData1,Data2"}
					fileType="csv"
					onConfirm={vi.fn()}
					onCancel={vi.fn()}
					theme={theme}
				/>,
			);
			return screen.getByRole("spinbutton", { name: /Header Row/i });
		};

		it("restores the row on blur after being cleared", () => {
			const input = renderCsv();
			expect(input).toHaveValue(2);
			fireEvent.change(input, { target: { value: "" } });
			fireEvent.blur(input);
			expect(input).toHaveValue(2);
		});

		it("clamps a row below 1 in the field, also when the row stays 1", () => {
			const input = renderCsv();
			fireEvent.change(input, { target: { value: "0" } });
			expect(input).toHaveValue(1);
			fireEvent.change(input, { target: { value: "-2" } });
			expect(input).toHaveValue(1);
		});

		it("can be cleared and retyped without snapping back", () => {
			const input = renderCsv();
			fireEvent.change(input, { target: { value: "3" } });
			fireEvent.change(input, { target: { value: "" } });
			expect(input).toHaveValue(null);
			fireEvent.change(input, { target: { value: "2" } });
			expect(input).toHaveValue(2);
			fireEvent.blur(input);
			expect(input).toHaveValue(2);
		});
	});

	it("finds the header row below title lines", () => {
		const onConfirm = vi.fn();
		render(
			<ImportSettingsDialog
				fileName="logger.csv"
				fileContent={
					"Logger 7\nExported today\nZeit;Temp\n05.03.2024 12:30;1,5\n13.03.2024 12:30;2,5"
				}
				fileType="csv"
				onConfirm={onConfirm}
				onCancel={vi.fn()}
				theme={theme}
			/>,
		);
		expect(screen.getByRole("spinbutton", { name: /Header Row/i })).toHaveValue(
			3,
		);
		expect(screen.getByText("Exported today")).toBeInTheDocument();
		fireEvent.click(screen.getByRole("button", { name: "Import Data" }));
		expect(onConfirm.mock.lastCall?.[0]).toMatchObject({
			startRow: 3,
			delimiter: ";",
			decimalPoint: ",",
			xAxisColumn: "Zeit",
			columnConfigs: [
				{ name: "Zeit", type: "date", dateFormat: "DD.MM.YYYY HH:mm" },
				{ name: "Temp", type: "numeric" },
			],
		});
	});

	it("keeps spreadsheet rows that start with #", () => {
		const onConfirm = vi.fn();
		render(
			<ImportSettingsDialog
				fileName="book.xlsx"
				fileContent={"#,Value\n1,2\n3,4"}
				fileType="excel"
				onConfirm={onConfirm}
				onCancel={vi.fn()}
				theme={theme}
			/>,
		);
		fireEvent.click(screen.getByRole("button", { name: "Import Data" }));
		expect(onConfirm.mock.lastCall?.[0]).toMatchObject({
			commentChar: "",
			columnConfigs: [{ name: "#" }, { name: "Value" }],
		});
	});

	it("shows how to pick the X column as visible text", () => {
		render(
			<ImportSettingsDialog
				fileName="test.csv"
				fileContent={"Time,Value\n1,2"}
				fileType="csv"
				onConfirm={vi.fn()}
				onCancel={vi.fn()}
				theme={theme}
			/>,
		);
		expect(
			screen.getByText("Click a column header to use it as the X axis."),
		).toBeVisible();
		expect(screen.getByTitle("Click to use Value as the X axis")).toBeVisible();
	});

	it("auto-detects semicolon delimiter and comma decimal point", () => {
		const csvContent = "Header1;Header2\n1,2;3,4\n5,6;7,8";
		const onConfirm = vi.fn();
		const onCancel = vi.fn();

		render(
			<ImportSettingsDialog
				fileName="test.csv"
				fileContent={csvContent}
				fileType="csv"
				onConfirm={onConfirm}
				onCancel={onCancel}
				theme={theme}
			/>,
		);

		// Delimiter should be detected as ";"
		const delimiterSelect = screen.getByLabelText(/Delimiter/i);
		expect(delimiterSelect).toHaveValue(";");

		// Decimal point should be detected as ","
		const decimalSelect = screen.getByLabelText(/Decimal Point/i);
		expect(decimalSelect).toHaveValue(",");
	});

	it("confirms the settings the shown preview was parsed with", async () => {
		const onConfirm = vi.fn();
		render(
			<ImportSettingsDialog
				fileName="test.csv"
				fileContent={"Comment Line\nHeader1,Header2\nData1,Data2"}
				fileType="csv"
				onConfirm={onConfirm}
				onCancel={vi.fn()}
				theme={theme}
			/>,
		);
		const confirm = screen.getByRole("button", { name: "Import Data" });

		// Confirmed before the preview caught up: start row and columns agree.
		fireEvent.change(screen.getByLabelText(/Header Row/i), {
			target: { value: "1" },
		});
		fireEvent.click(confirm);
		expect(onConfirm.mock.lastCall?.[0]).toMatchObject({
			startRow: 2,
			columnConfigs: [{ name: "Header1" }, { name: "Header2" }],
		});

		await screen.findByRole("button", { name: "Comment Line" });
		fireEvent.click(confirm);
		expect(onConfirm.mock.lastCall?.[0]).toMatchObject({
			startRow: 1,
			columnConfigs: [{ name: "Comment Line" }],
		});
	});

	it("auto-detects tab delimiter and dot decimal point", () => {
		const csvContent = "Header1\tHeader2\n1.2\t3.4\n5.6\t7.8";
		const onConfirm = vi.fn();
		const onCancel = vi.fn();

		render(
			<ImportSettingsDialog
				fileName="test.csv"
				fileContent={csvContent}
				fileType="csv"
				onConfirm={onConfirm}
				onCancel={onCancel}
				theme={theme}
			/>,
		);

		// Delimiter should be detected as "\t"
		const delimiterSelect = screen.getByLabelText(/Delimiter/i);
		expect(delimiterSelect).toHaveValue("\t");

		// Decimal point should be detected as "."
		const decimalSelect = screen.getByLabelText(/Decimal Point/i);
		expect(decimalSelect).toHaveValue(".");
	});

	it("uses the default delimiter instead of detection when given", () => {
		render(
			<ImportSettingsDialog
				fileName="single.tsv"
				fileContent={"a,b\n1,2"}
				fileType="csv"
				defaultDelimiter={"\t"}
				onConfirm={vi.fn()}
				onCancel={vi.fn()}
			/>,
		);
		expect(screen.getByLabelText(/Delimiter/i)).toHaveValue("\t");
	});

	it("shows busy state and blocks confirm/cancel while importing", () => {
		const onConfirm = vi.fn();
		const onCancel = vi.fn();
		render(
			<ImportSettingsDialog
				fileName="test.csv"
				fileContent={"A,B\n1,2"}
				fileType="csv"
				isImporting
				onConfirm={onConfirm}
				onCancel={onCancel}
			/>,
		);
		const confirm = screen.getByRole("button", { name: /Importing/ });
		expect(confirm).toBeDisabled();
		expect(confirm).toHaveAttribute("aria-busy", "true");
		fireEvent.click(confirm);
		expect(onConfirm).not.toHaveBeenCalled();
		expect(screen.getByLabelText("Close dialog")).toBeDisabled();
		expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
	});

	it("is titled by the file, starts on the first setting, confirms bottom-right", () => {
		render(
			<ImportSettingsDialog
				fileName="test.csv"
				fileContent={"A,B\n1,2"}
				fileType="csv"
				onConfirm={vi.fn()}
				onCancel={vi.fn()}
			/>,
		);
		expect(screen.getByRole("dialog", { name: "test.csv" })).toBeInTheDocument();
		expect(screen.getByLabelText(/Delimiter/i)).toHaveFocus();
		const confirm = screen.getByRole("button", { name: "Import Data" });
		expect(confirm.closest(".modal-footer")).not.toBeNull();
	});

	it("notes a truncated preview and shows its head rows only", () => {
		const lines = ["n"];
		for (let i = 1; i <= 80; i++) lines.push(`v${i}`);
		render(
			<ImportSettingsDialog
				fileName="big.csv"
				fileContent={lines.join("\n")}
				previewTruncated
				fileType="csv"
				onConfirm={vi.fn()}
				onCancel={vi.fn()}
			/>,
		);
		expect(
			screen.getByText(/Preview shows the first 50 rows/),
		).toBeInTheDocument();
		expect(screen.getByText("v50")).toBeInTheDocument();
		expect(screen.queryByText("v51")).not.toBeInTheDocument();
		expect(screen.queryByText("v80")).not.toBeInTheDocument();
	});

	it(
		"has no axe violations",
		async () => {
			const { container } = render(
				<ImportSettingsDialog
					fileName="test.csv"
					fileContent={"Header1,Header2\n1,2\n3,4"}
					fileType="csv"
					onConfirm={vi.fn()}
					onCancel={vi.fn()}
					theme={theme}
				/>,
			);
			expect(await axe(container)).toHaveNoViolations();
		},
		AXE_TIMEOUT_MS,
	);
});

import assert from "node:assert/strict";
import { it } from "node:test";

import { detectDecimalPoint, detectDelimiter } from "../detectors.js";
import { detectHeaderRow } from "../headerRow.js";
import { contentRecords } from "../preview.js";

const go = (text) => {
	const d = detectDelimiter(text, "csv");
	return detectHeaderRow(
		contentRecords(text, d, "#"),
		d,
		detectDecimalPoint(text, d),
	);
};

for (const [_n, t, e] of [
	["plain", "t,v\n1,2\n3,4", 1],
	["2 preamble", "Logger XY\nSerial 123\nt;v\n1,5;2\n3;4\n5;6", 3],
	[
		"key value preamble 2 cols",
		"Device;Logger X\nSerial;12345\nTime;Temp\n05.03.2024 12:00;1,5\n05.03.2024 12:01;2,5\n05.03.2024 12:02;2,5",
		3,
	],
	["units row", "Time;Temp\ns;°C\n1;2\n3;4\n5;6", 1],
	["units in words", "Year,Births,Share\n,in 1000,in %\n1,2,3\n4,5,6\n7,8,9", 1],
	["preamble+units", "Export\nTime;Temp\n[s];[°C]\n1;2\n3;4\n5;6", 2],
	["excel title", "Report,,\n,,\nt,a,b\n1,2,3\n4,5,6", 3],
	["no header after preamble", "Report\n1,2\n3,4\n5,6", 2],
	["no header", "1,2\n3,4", 1],
	["year names", "Monat;2019;2020\nJan;1;2\nFeb;3;4\nMar;5;6", 1],
	["text only", "name,city\na,b\nc,d", 1],
	["text only with a title", "Notes,,\nNo.,Table,Text\na,b,c\nd,e,f", 2],
	["comment+blank+title", "# c\n\nTitle\n\nt,v\n1,2\n3,4", 2],
	["single column", "v\n1\n2", 1],
	["one data row", "t,v\n1,2", 1],
	["categorical col", "Title\nt,s,v\n1,a,2\n2,b,3\n3,a,4", 2],
	["gaps at start", "t,v,w\n1,,\n2,,\n3,4,5\n4,5,6", 1],
	[
		"section headings",
		"Title,,\nKind,2019,2020\nCars in total,,\nPetrol,1,2\nDiesel,3,4\nTrucks,,\nGas,5,6",
		2,
	],
	[
		"withheld values",
		"Title,,\n,Jan,Feb\nProduced,.,.\nReused,*,*\nImported,1.5,2.5\nExported,[x],3.5",
		2,
	],
	[
		"narrower than the sheet",
		"Title,,,,,\nt,v,,,,\n1,2,,,,\n3,4,,,,\n5,6,,,,\na,b,c,d,e,f",
		2,
	],
	["header only", "t,v", 1],
	["empty", "", 1],
])
	it(`${_n}`, () => assert.equal(go(t), e));

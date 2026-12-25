/** @import { XAxisConfig } from "../../services/persistence.js" */
import { toScale } from "../../utils/axisScale.js";
import { findClosest } from "../../utils/binarySearch.js";
import { screenToWorld, worldToScreen } from "../../utils/coords.js";
import { formatReading } from "../../utils/displayFormat.js";
import { formatFullDate } from "../../utils/time.js";
/** @import { SeriesMetadata } from "./seriesMetadata.js" */

/**
 * @typedef {object} SnapItem
 * @property {string} seriesId
 * @property {string} label
 * @property {number} value
 * @property {number} xValue World x of this series' snapped sample (its own x axis).
 * @property {string} xAxisId
 * @property {string} yAxisId
 * @property {string} [valueLabel]
 * @property {string} color
 * @property {number} yScreen
 * @property {number} xScreen
 * @property {string} pointStyle
 * @property {string} lineStyle
 */

/**
 * @typedef {object} SnapGroup
 * @property {string} xLabel
 * @property {string} xAxisName
 * @property {SnapItem[]} items
 */

/**
 * @typedef {object} SnapResult
 * @property {number} snapScreenX
 * @property {number} snapX World x of the closest sample overall, on axis `snapXAxisId`.
 * @property {string} snapXAxisId
 * @property {SnapGroup[]} entries
 */

/**
 * @typedef {object} ComputeSnapParams
 * @property {{ x: number; y: number }} pos
 * @property {SeriesMetadata[]} seriesMetadata
 * @property {Record<string, string>} xAxisNameById
 * @property {number} width
 * @property {number} height
 * @property {{ top: number; right: number; bottom: number; left: number }} padding
 */

/**
 * @param {ComputeSnapParams} options
 * @returns {SnapResult | null}
 */
export function computeSnap({
	pos,
	seriesMetadata,
	xAxisNameById,
	width,
	height,
	padding,
}) {
	if (seriesMetadata.length === 0) return null;
	const firstXAxis = seriesMetadata[0].xAxis;
	if (!firstXAxis) return null;

	let bestDist = Infinity;
	/** @type {number | null} */
	let bestXWorld = null;
	/** @type {XAxisConfig | null} */
	let bestSeriesXConf = null;
	/** @type {Map<string, number>} */
	const closestIdxByDataset = new Map();

	// Series sharing a dataset share xCol/xAxis, so one evaluation per dataset suffices.
	seriesMetadata.forEach(({ ds, xAxis, xCol }) => {
		if (closestIdxByDataset.has(ds.id)) return;
		const xData = xCol.data;
		const refX = xCol.refPoint;
		const xLog = xAxis.scale === "log";
		const sVp = {
			xMin: xAxis.min,
			xMax: xAxis.max,
			yMin: 0,
			yMax: 100,
			width,
			height,
			padding,
			xLog,
		};
		const sMouseWorld = screenToWorld(pos.x, pos.y, sVp);
		const cachedIdx = findClosest(xData, sMouseWorld.x, refX);
		// Nearest on screen: on a log axis that is nearest in log10 space,
		// which can be the neighbour of the value-nearest sample.
		const mouseU = toScale(sMouseWorld.x, xLog);
		let dsIdx = cachedIdx;
		let dsDist = Infinity;
		for (let i = cachedIdx - 1; i <= cachedIdx + 1; i++) {
			if (i < 0 || i >= xData.length) continue;
			const wx = xData[i] + refX;
			const d = Math.abs(toScale(wx, xLog) - mouseU);
			if (xLog && d < dsDist) {
				dsDist = d;
				dsIdx = i;
			}
			if (d < bestDist) {
				bestDist = d;
				bestXWorld = wx;
				bestSeriesXConf = xAxis;
			}
		}
		closestIdxByDataset.set(ds.id, dsIdx);
	});

	if (bestXWorld === null || !bestSeriesXConf) return null;
	const finalBestXWorld = /** @type {number} */ (bestXWorld);
	const finalXConf = /** @type {XAxisConfig} */ (bestSeriesXConf);

	/** @type {Map<string, SnapGroup>} */
	const entriesMap = new Map();

	seriesMetadata.forEach(({ series: s, ds, xAxis, xCol, yCol, axis }) => {
		const xData = xCol.data,
			yData = yCol.data;
		const refX = xCol.refPoint,
			refY = yCol.refPoint;
		const bestI = /** @type {number} */ (closestIdxByDataset.get(ds.id));
		const yVal = yData[bestI] + refY;
		const xVal = xData[bestI] + refX;
		const label = s.name || s.yColumn;
		const xCatLabel = xCol.categoryLabels?.[Math.round(xVal)];
		const xLab =
			xCatLabel !== undefined
				? xCatLabel
				: xAxis.xMode === "date"
					? formatFullDate(xVal)
					: formatReading(xVal);

		const xAxisName = xAxisNameById[xAxis.id] || "Unknown Axis";
		const groupKey = `${xLab}|${xAxisName}`;

		const yScreen = worldToScreen(0, yVal, {
			xMin: 0,
			xMax: 1,
			yMin: axis.min,
			yMax: axis.max,
			width,
			height,
			padding,
			yLog: axis.scale === "log",
		}).y;

		const xScreen = worldToScreen(xVal, 0, {
			xMin: xAxis.min,
			xMax: xAxis.max,
			yMin: 0,
			yMax: 1,
			width,
			height,
			padding,
			xLog: xAxis.scale === "log",
		}).x;

		let group = entriesMap.get(groupKey);
		if (!group) {
			group = { xLabel: xLab, xAxisName, items: [] };
			entriesMap.set(groupKey, group);
		}
		const yCatLabel = yCol.categoryLabels?.[Math.round(yVal)];
		group.items.push({
			seriesId: s.id,
			label,
			value: yVal,
			xValue: xVal,
			xAxisId: xAxis.id,
			yAxisId: axis.id,
			valueLabel: yCatLabel,
			color: s.lineColor || "#333",
			yScreen,
			xScreen,
			pointStyle: s.pointStyle,
			lineStyle: s.lineStyle,
		});
	});

	const entries = Array.from(entriesMap.values());
	const snapScreenX = worldToScreen(finalBestXWorld, 0, {
		xMin: finalXConf.min,
		xMax: finalXConf.max,
		yMin: 0,
		yMax: 100,
		width,
		height,
		padding,
		xLog: finalXConf.scale === "log",
	}).x;
	return {
		snapScreenX,
		snapX: finalBestXWorld,
		snapXAxisId: finalXConf.id,
		entries,
	};
}

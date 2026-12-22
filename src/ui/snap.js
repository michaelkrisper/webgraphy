import { computeSnap } from "../chart/crosshair/index.js";
import { getAxisById } from "../utils/axisCalculations.js";
import { insideAxes, plotData, plotLayout } from "./plot.js";
import { liveAxes } from "./viewport.js";

/**
 * The samples nearest to a point of the plot, as it is on screen.
 * @param {import("./plot.js").Point} pos
 */
export function snapAt(pos) {
	if (!insideAxes(pos)) return null;
	const { metadata, xAxisNames } = plotData();
	const { xAxes, yAxes } = liveAxes();
	const { width, height, padding } = plotLayout();
	return computeSnap({
		pos,
		seriesMetadata: metadata.map((m) => ({
			...m,
			xAxis: getAxisById(xAxes, m.xAxis.id) ?? m.xAxis,
			axis: getAxisById(yAxes, m.axis.id) ?? m.axis,
		})),
		xAxisNameById: xAxisNames,
		width,
		height,
		padding,
	});
}

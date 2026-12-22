// The chart: tells the renderer what to draw and puts everything on the plot
// together.

import {
	CHART_KEYS_DESCRIPTION,
	describeChart,
} from "../chart/chartDescription.js";
import { sceneContext } from "../chart/chartLayout.js";
import { createRenderer } from "../chart/renderer.js";
import { ChartGantt, Expand } from "../icons/iconData.js";
import { graphStore } from "../store/graphStore.js";
import { hexToRgba } from "../utils/colors.js";
import { lineWidthOf } from "../utils/lineWidth.js";
import { SHORTCUTS, shortcutHint } from "../utils/shortcuts.js";
import { axisZones } from "./axisZones.js";
import { crosshair } from "./crosshair.js";
import { el } from "./dom.js";
import { emptyState } from "./emptyState.js";
import { fitAll, fitNewData, fitStacked } from "./fits.js";
import { icon, iconButton } from "./icon.js";
import { legend } from "./legend.js";
import { measureTools } from "./measure.js";
import { plot, plotData, plotLayout, plotSize } from "./plot.js";
import { currentTheme, themeStore } from "./theme.js";
import { schedule, view, watch } from "./view.js";
import { onFrame, requestFrame } from "./viewport.js";
import "./chartInput.js";

/** @import { RenderFailure } from "../chart/renderFailure.js" */
/** @import { RendererSeriesInput } from "../chart/rendererCore.js" */

const canvas = el("canvas", {
	role: "img",
	tabindex: 0,
	"aria-description": CHART_KEYS_DESCRIPTION,
});

/** @param {RenderFailure} failure */
function explainFailure(failure) {
	plot.append(
		el(
			"div",
			{ class: "render-failure", role: "alert" },
			el(
				"div",
				null,
				el("strong", null, "The chart cannot be displayed"),
				el(
					"p",
					null,
					failure === "shader"
						? "The graphics driver could not set up WebGL 2 to draw the plot."
						: "This browser did not provide WebGL 2, which WebGraphy needs to draw the plot.",
				),
				el(
					"p",
					null,
					"Try a current version of Chrome, Edge or Firefox, and make sure hardware acceleration is turned on in the browser settings.",
					failure === "shader" && " Updating the graphics driver may also help.",
				),
			),
		),
	);
}

const renderer = createRenderer(canvas, explainFailure);

function updateScene() {
	const { dpr, pixelWidth, pixelHeight } = plotSize.getState();
	const pixels = { dpr, pixelWidth, pixelHeight };
	const { series } = graphStore.getState();
	renderer.setScene(sceneContext(plotLayout(), series, currentTheme(), pixels));
	requestFrame();
}

/** @returns {RendererSeriesInput[]} */
function rendererSeries() {
	const { previewColor, previewStyle } = graphStore.getState();
	return plotData().metadata.map(({ series, xAxis, axis, xCol, yCol }) => {
		// While choosing, the choice shows on the plot before it is made.
		const s = {
			...series,
			...(previewStyle?.seriesId === series.id && previewStyle),
		};
		const color =
			previewColor?.seriesId === series.id ? previewColor.color : undefined;
		return {
			id: s.id,
			xAxisId: xAxis.id,
			yAxisId: axis.id,
			hidden: false,
			xData: xCol.data,
			yData: yCol.data,
			xRef: xCol.refPoint,
			yRef: yCol.refPoint,
			lineColorRgba: hexToRgba(color ?? s.lineColor),
			pointColorRgba: hexToRgba(color ?? s.pointColor),
			lineStyle: s.lineStyle,
			pointStyle: s.pointStyle,
			lineWidth: lineWidthOf(s),
		};
	});
}

function updateSeries() {
	renderer.setSeries(rendererSeries());
	requestFrame();
}

function updateDescription() {
	const { series, datasets, xAxes, yAxes } = graphStore.getState();
	canvas.setAttribute(
		"aria-label",
		describeChart({ series, datasets, xAxes, yAxes }),
	);
}

onFrame(({ xAxes, yAxes, moving }) => {
	/** @param {typeof xAxes | typeof yAxes} axes */
	const slim = (axes) =>
		axes.map(({ id, min, max, scale }) => ({ id, min, max, scale }));
	renderer.draw(
		slim(xAxes),
		slim(yAxes),
		moving,
		graphStore.getState().highlightedSeriesId,
	);
});

const later = (/** @type {() => void} */ job) => () => schedule(job);
watch(graphStore, () => [plotLayout()], later(updateScene));
watch(
	plotSize,
	(s) => [s.width, s.height, s.dpr, s.pixelWidth, s.pixelHeight],
	later(updateScene),
);
watch(themeStore, (s) => [s.name], later(updateScene));
watch(
	graphStore,
	(s) => [plotData().metadata, s.previewColor, s.previewStyle],
	later(updateSeries),
);
watch(graphStore, (s) => [s.highlightedSeriesId], requestFrame);
watch(
	graphStore,
	(s) => [s.series, s.datasets, s.xAxes, s.yAxes],
	later(updateDescription),
);
watch(
	graphStore,
	(s) => [s.series, s.datasets, s.xAxes, s.isLoaded],
	later(fitNewData),
);
updateScene();
updateSeries();
updateDescription();

const stackedHint = shortcutHint(SHORTCUTS.stackedFit);
const fitAllHint = shortcutHint(SHORTCUTS.fitAll);

const fitButtons = view(() => {
	const { padding } = plotLayout();
	/** @param {number} left */
	const at = (left) => ({
		bottom: `${padding.bottom - 29}px`,
		left: `${padding.left + left}px`,
	});
	return el(
		"div",
		{ hidden: graphStore.getState().datasets.length === 0 },
		iconButton(
			icon(ChartGantt, 18),
			`Stacked Fit — each Y axis fitted to its own slice (${stackedHint})`,
			`Fits each Y axis into its own horizontal slice (${stackedHint})`,
			fitStacked,
			{
				class: "chart-action-btn",
				"aria-label": "Stacked Fit",
				"aria-keyshortcuts": stackedHint,
				style: at(-57),
			},
		),
		iconButton(
			icon(Expand, 18),
			`Fit All (${fitAllHint})`,
			`Fits every axis to its data (${fitAllHint})`,
			() => fitAll(),
			{
				class: "chart-action-btn",
				"aria-label": "Fit All",
				"aria-keyshortcuts": fitAllHint,
				style: at(-29),
			},
		),
	);
});
watch(graphStore, (s) => [plotLayout(), s.datasets], fitButtons.refresh);
watch(plotSize, () => [plotLayout()], fitButtons.refresh);

plot.append(
	emptyState,
	el("div", { class: "chart-webgl-layer" }, canvas),
	axisZones,
	fitButtons.node,
	...measureTools,
	...crosshair,
	legend,
);

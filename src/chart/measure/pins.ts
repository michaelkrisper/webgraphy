// Measurement pins: click-placed cursors A and B, held in data coordinates
// so they stay on their samples through pan and zoom.

import type { SnapResult } from "../crosshair/types";

export interface PinPoint {
	seriesId: string;
	label: string;
	color: string;
	lineStyle: string;
	pointStyle: string;
	xAxisId: string;
	yAxisId: string;
	/** World coordinates of the snapped sample on the series' own axes. */
	x: number;
	y: number;
	/** Tooltip-formatted x (date/category aware). */
	xLabel: string;
	/** Category label of `y`, if the column is categorical. */
	valueLabel?: string;
}

export interface Pin {
	xAxisId: string;
	x: number;
	points: PinPoint[];
}

export interface PinPair {
	a: Pin | null;
	b: Pin | null;
}

export type PinId = "a" | "b";

export const NO_PINS: PinPair = { a: null, b: null };

export function pinFromSnap(snap: SnapResult): Pin {
	const points: PinPoint[] = [];
	for (const g of snap.entries) {
		for (const i of g.items) {
			points.push({
				seriesId: i.seriesId,
				label: i.label,
				color: i.color,
				lineStyle: i.lineStyle,
				pointStyle: i.pointStyle,
				xAxisId: i.xAxisId,
				yAxisId: i.yAxisId,
				x: i.xValue,
				y: i.value,
				xLabel: g.xLabel,
				valueLabel: i.valueLabel,
			});
		}
	}
	return { xAxisId: snap.snapXAxisId, x: snap.snapX, points };
}

/** First click sets A, later clicks (re)place B so A stays the reference. */
export function addPin(pins: PinPair, pin: Pin): PinPair {
	return pins.a ? { a: pins.a, b: pin } : { a: pin, b: null };
}

/** Removing A promotes B, so a lone pin is always A. */
export function removePin(pins: PinPair, id: PinId): PinPair {
	return id === "a" ? { a: pins.b, b: null } : { a: pins.a, b: null };
}

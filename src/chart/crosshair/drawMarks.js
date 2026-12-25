/** @import { SnapResult } from "./computeSnap.js" */

/** Half the size of a mark, */
const MARK_PX = 5.5;
/** and of the white behind it. */
const HALO_PX = 6.5;
const HALO = "rgba(255, 255, 255, 0.9)";

/**
 * @param {string} style
 * @param {number} x
 * @param {number} y
 * @param {number} half
 */
function markPath(style, x, y, half) {
	const path = new Path2D();
	if (style === "square") {
		path.rect(x - half, y - half, half * 2, half * 2);
	} else if (style === "cross") {
		path.moveTo(x - half, y - half);
		path.lineTo(x + half, y + half);
		path.moveTo(x + half, y - half);
		path.lineTo(x - half, y + half);
	} else {
		path.arc(x, y, half, 0, Math.PI * 2);
	}
	return path;
}

/**
 * The line at the pointer and a mark on every sample next to it.
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} options
 * @param {SnapResult} options.snap
 * @param {number} options.x of the pointer
 * @param {string} options.lineColor
 * @param {string} options.plotBg
 * @param {{ top: number, right: number, bottom: number, left: number }} options.padding
 * @param {number} options.width
 * @param {number} options.height
 */
export function drawMarks(
	ctx,
	{ snap, x, lineColor, plotBg, padding, width, height },
) {
	const right = width - padding.right;
	const bottom = height - padding.bottom;
	/** @param {Path2D} path @param {string} color @param {number} lineWidth */
	const stroke = (path, color, lineWidth) => {
		ctx.strokeStyle = color;
		ctx.lineWidth = lineWidth;
		ctx.stroke(path);
	};
	/** @param {Path2D} path @param {string} color */
	const fill = (path, color) => {
		ctx.fillStyle = color;
		ctx.fill(path);
	};

	const line = new Path2D();
	line.moveTo(x, padding.top);
	line.lineTo(x, bottom);
	ctx.setLineDash([3, 3]);
	stroke(line, lineColor, 1);
	ctx.setLineDash([]);

	for (const { items } of snap.entries) {
		for (const { xScreen, yScreen, pointStyle, color } of items) {
			// Not over the axes. A value a log axis has no place for is NaN and
			// fails this too.
			const isInside =
				xScreen >= padding.left &&
				xScreen <= right &&
				yScreen >= padding.top &&
				yScreen <= bottom;
			if (!isInside) continue;
			const mark = markPath(pointStyle, xScreen, yScreen, MARK_PX);
			if (pointStyle === "cross") {
				stroke(mark, HALO, 5);
				stroke(mark, color, 2.5);
			} else {
				fill(markPath(pointStyle, xScreen, yScreen, HALO_PX), HALO);
				fill(mark, color);
				stroke(mark, plotBg, 2.5);
			}
		}
	}
}
